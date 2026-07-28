import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const checker = resolve('tools/checks/develop-artifact.js');

let root;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function write(rel, content) {
  root ??= mkdtempSync(join(tmpdir(), 'pythia-develop-artifact-'));
  const abs = join(root, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, content, 'utf8');
  return abs;
}

function run(file) {
  const r = spawnSync(process.execPath, [checker, file], { encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr };
}

function baseArtifact({ taskResults, handoff, extra = '' }) {
  return `# Develop: sample

## Tasks

- [x] T001 first task
- [ ] T002 second task

## Round D1 — 2026-07-26

### Summary

Sample round.

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
${taskResults}

### Changes

- sample change

${extra}
### Handoff

${handoff}
`;
}

describe('develop-artifact.js — tasks.unenumerated', () => {
  it('conforming: every task has a Task Results row', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | blocked | needs T001 |',
      handoff: '- T002: blocked: needs registry decided first',
    }));
    const r = run(file);
    expect(r.code).toBe(0);
  });

  it('violating: T002 missing from Task Results', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |',
      handoff: 'nothing else open',
    }));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/tasks\.unenumerated/);
  });
});

describe('develop-artifact.js — handoff.unaccounted', () => {
  it('conforming: blocked task has a blocked: reason', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | blocked | needs T001 |',
      handoff: '- T002: blocked: needs registry decided first',
    }));
    expect(run(file).code).toBe(0);
  });

  it('violating: blocked task has no stated reason', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | blocked | needs T001 |',
      handoff: 'Steps 2 remain pending for subsequent rounds.',
    }));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/handoff\.unaccounted/);
  });

  it('violating: pending is not a valid outcome', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | pending | not created yet |',
      handoff: 'nothing stated',
    }));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/task_results\.outcome_vocabulary/);
  });

  it('violating: T1 must not be satisfied by a reason stated only for T10 (substring collision)', () => {
    const content = `# Develop: sample

## Tasks

- [ ] T1 short task
- [x] T10 long task

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T1 | blocked | needs something |
| T10 | done | ok |

### Handoff

- T10: blocked: this reason is only about T10, not T1
`;
    const file = write('a.develop.md', content);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/handoff\.unaccounted.*\bT1\b/);
  });
});

describe('develop-artifact.js — deviations.vocabulary', () => {
  const deviationsSection = (row) => `### Deviations

| ID | Severity | Type | What | Ref | Status |
| -- | -------- | ---- | ---- | --- | ------ |
${row}

`;

  it('conforming: valid severity/type/status', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | done | ok |',
      handoff: 'all closed',
      extra: deviationsSection('| D-01 | error | defect | check not run | Step 1 | open |'),
    }));
    // an open/error row is a Deviations-vocabulary conformance question only; review gating is a separate action.
    const r = run(file);
    expect(r.stderr).not.toMatch(/deviations\.vocabulary/);
  });

  it('violating: bad severity value', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | done | ok |',
      handoff: 'all closed',
      extra: deviationsSection('| D-01 | critical | defect | check not run | Step 1 | open |'),
    }));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/deviations\.vocabulary/);
  });
});

describe('develop-artifact.js — evidence.result_vocabulary', () => {
  const evidenceSection = (row) => `### Evidence

| ID | Command | Result | Exit | Output |
| -- | ------- | ------ | ---- | ------ |
${row}

`;

  it('conforming: Result is ran', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | done | ok |',
      handoff: 'all closed',
      extra: evidenceSection('| check-all | `/pythia:kernel check all` | ran | 0 | clean |'),
    }));
    expect(run(file).stderr).not.toMatch(/evidence\.result_vocabulary/);
  });

  it('violating: Result is a verdict word', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | done | ok |',
      handoff: 'all closed',
      extra: evidenceSection('| check-all | `/pythia:kernel check all` | pass | 0 | clean |'),
    }));
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/evidence\.result_vocabulary/);
  });
});

describe('develop-artifact.js — review_response severity lookup', () => {
  it('fails when an error-severity linked finding is acknowledged', () => {
    const review = `# Review: sample

## Round CR1 — 2026-07-28

### Findings

**F1**

- severity: error
- type: correctness
- confidence: 9/10
- where: file.ts
- claim: wrong
- evidence: direct code read
- impact: bad
`;
    const reviewPath = write('sample.code-review.md', review);
    const develop = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-28

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Review Response

| Finding | Disposition | Evidence / rebuttal |
| ------- | ------------ | -------------------- |
| [CR1/F1](./sample.code-review.md#f1@based-on) | acknowledged | none |

### Handoff

none
`;
    const developPath = write('sample.develop.md', develop);
    const r = run(developPath);
    expect(reviewPath).toBeTruthy();
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/review_response\.coverage/);
  });
});

describe('develop-artifact.js — outofplan.shape', () => {
  it('conforming: all columns present', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Out of plan

| What | Round | Rationale | Touch |
| ---- | ----- | --------- | ----- |
| side fix | D1 | needed for step | file.js |

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    expect(run(file).stderr).not.toMatch(/outofplan\.shape/);
  });

  it('violating: empty column', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Out of plan

| What | Round | Rationale | Touch |
| ---- | ----- | --------- | ----- |
| side fix | D1 |  | file.js |

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/outofplan\.shape/);
  });
});

describe('develop-artifact.js — decision_log.entry_format', () => {
  it('conforming: author(round): text', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Decision Log

- user(D1): keep contracts split across two files.
- agent(D1): chose approach X.

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    expect(run(file).stderr).not.toMatch(/decision_log\.entry_format/);
  });

  it('violating: bad author value', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Decision Log

- human(D1): keep contracts split across two files.

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/decision_log\.entry_format/);
  });
});

describe('develop-artifact.js — review_response.coverage', () => {
  it('conforming: valid disposition, no acknowledged on error finding', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Review Response

| Finding | Disposition | Evidence / rebuttal |
| ------- | ----------- | -------------------- |
| [R1/P1](./sample.review.md#p1@based-on) | fixed | see Changes |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    write('sample.review.md', '# Review: sample\n');
    expect(run(file).stderr).not.toMatch(/review_response\.coverage/);
  });

  it('violating: invalid disposition value', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Review Response

| Finding | Disposition | Evidence / rebuttal |
| ------- | ----------- | -------------------- |
| [R1/P1](./sample.review.md#p1@based-on) | verified | see Changes |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    write('sample.review.md', '# Review: sample\n');
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/review_response\.coverage/);
  });
});

describe('develop-artifact.js — review_response.unresolvable', () => {
  it('violating: linked sibling missing', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-26

### Summary

s

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

### Review Response

| Finding | Disposition | Evidence / rebuttal |
| ------- | ----------- | -------------------- |
| [R1/P1](./missing.review.md#p1@based-on) | fixed | see Changes |

### Handoff

none
`;
    const file = write('a.develop.md', content);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/review_response\.unresolvable/);
  });
});

describe('develop-artifact.js — deviations.dropped', () => {
  const deviationsSection = (row) => `### Deviations

| ID | Severity | Type | What | Ref | Status |
| -- | -------- | ---- | ---- | --- | ------ |
${row}

`;

  it('conforming: earlier open deviation is closed in the latest table', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-26

### Summary

first

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

${deviationsSection('| D-01 | warn | intentional | first gap | Step 1 | open |')}
### Handoff

none

## Round D2 — 2026-07-27

### Summary

second

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

${deviationsSection('| D-01 | warn | intentional | first gap | Step 1 | closed |\n| D-02 | warn | not-done | second gap | Step 2 | open |')}
### Handoff

none
`;
    const file = write('a.develop.md', content);
    expect(run(file).code).toBe(0);
  });

  it('violating: open deviation from an earlier round is absent in the latest table', () => {
    const content = `# Develop: sample

## Tasks

- [x] T001 first task

## Round D1 — 2026-07-26

### Summary

first

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

${deviationsSection('| D-01 | warn | intentional | first gap | Step 1 | open |')}
### Handoff

none

## Round D2 — 2026-07-27

### Summary

second

### Task Results

| Task | Result | Notes |
| ---- | ------ | ----- |
| T001 | done | ok |

${deviationsSection('| D-02 | warn | not-done | reissued same gap | Step 2 | open |')}
### Handoff

none
`;
    const file = write('a.develop.md', content);
    const r = run(file);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/deviations\.dropped.*D-01/);
  });
});

describe('develop-artifact.js — minimal plan-free artifact passes clean', () => {
  it('single-task, no optional sections', () => {
    const file = write('a.develop.md', baseArtifact({
      taskResults: '| T001 | done | ok |\n| T002 | done | ok |',
      handoff: 'none',
    }));
    expect(run(file).code).toBe(0);
  });
});
