import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const checker = resolve('tools/checks/review-artifact.js');

let root;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function write(rel, content) {
  root ??= mkdtempSync(join(tmpdir(), 'pythia-review-artifact-'));
  const abs = join(root, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, content, 'utf8');
  return abs;
}

function run(file) {
  const r = spawnSync(process.execPath, [checker, file], { encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr };
}

const valid = `# Review: sample

## Metadata

- status: active
- verdict: needs-fixes
- round: CR1
- develop: D1
- updated: 2026-07-28

## Round CR1 — 2026-07-28

- checks: [D1](./sample.develop.md#round-d1--2026-07-28@source)
- verdict: needs-fixes
- next: develop

### Summary

Substantive review.

### Dimensions

| Dimension | Status | Notes |
| --------- | ------ | ----- |
| correctness | findings | found a defect |
| design | clean | checked local structure |
| architecture | clean | checked boundaries |
| patterns | clean | checked conventions |
| security | clean | checked obvious risks |
| test-validation-coverage | findings | missing validation |
| scope-hygiene | unevaluable | no diff available |
| acceptance | n/a | no plan sibling in fixture |

### Findings

**F1**

- severity: error
- type: correctness
- confidence: 9/10
- where: file.ts
- claim: behavior is wrong
- evidence: direct code read
- impact: must not ship

### Acceptance Coverage

| Item | Status | Evidence / reason |
| ---- | ------ | ----------------- |
| n/a — no plan | n/a | fixture has no plan sibling |

### Out of change scope

None

### Follow-up Tasks

- fix F1
`;

describe('review-artifact.js', () => {
  it('passes on a conforming artifact', () => {
    const file = write('a.code-review.md', valid);
    expect(run(file).code).toBe(0);
  });

  it('fails when a required dimension row is missing', () => {
    const file = write('a.code-review.md', valid.replace('| security | clean | checked obvious risks |\n', ''));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/dimensions\.unevaluated/);
  });

  it('fails when a finding is missing required fields', () => {
    const file = write('a.code-review.md', valid.replace('- impact: must not ship\n', ''));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/findings\.shape/);
  });

  it('fails when a non-F{N} finding id is used', () => {
    const file = write('a.code-review.md', valid.replace('**F1**', '**P1**'));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/findings\.id_shape/);
  });

  it('fails when an error finding is under Low-confidence observations', () => {
    const file = write('a.code-review.md', `${valid}

### Low-confidence observations

**F2**

- severity: error
- type: correctness
- confidence: 3/10
- where: file.ts
- claim: maybe wrong
- evidence: weak pattern
- impact: would block if true
`);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/findings\.confidence_tail_error/);
  });

  it('fails when ### Out of change scope is missing', () => {
    const file = write('a.code-review.md', valid.replace('### Out of change scope\n\nNone\n\n', ''));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/outofscope\.missing/);
  });

  it('fails when develop metadata does not match the latest round checks link', () => {
    const file = write('a.code-review.md', valid.replace('- develop: D1\n', '- develop: D2\n'));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/metadata\.develop_mismatch/);
  });

  it('fails when acceptance coverage has fewer rows than the plan requires', () => {
    root = mkdtempSync(join(tmpdir(), 'pythia-review-artifact-plan-'));
    const planDir = join(root, 'plan');
    const developDir = join(root, 'develop');
    mkdirSync(planDir, { recursive: true });
    mkdirSync(developDir, { recursive: true });
    writeFileSync(join(planDir, 'sample.plan.md'), `# Plan: sample

## Acceptance

- [ ] AC1 first item
- [ ] AC2 second item
`, 'utf8');
    const review = valid
      .replace('### Acceptance Coverage\n\n| Item | Status | Evidence / reason |\n| ---- | ------ | ----------------- |\n| n/a — no plan | n/a | fixture has no plan sibling |\n\n', '')
      .replace('| acceptance | n/a | no plan sibling in fixture |', '| acceptance | findings | only one row for two plan items |');
    const file = join(developDir, 'sample.code-review.md');
    writeFileSync(file, review, 'utf8');
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/acceptance\.uncovered/);
  });
});
