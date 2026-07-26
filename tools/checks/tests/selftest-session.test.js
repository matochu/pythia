import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const checker = resolve('tools/checks/selftest-session.js');

function run(sessionDir, ...args) {
  const r = spawnSync(process.execPath, [checker, sessionDir, ...args], { encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr, stdout: r.stdout };
}

function makeSession() {
  const root = mkdtempSync(join(tmpdir(), 'selftest-session-'));
  const dir = join(root, '260715-115527-selftest-selftest');
  mkdirSync(join(dir, 'report'), { recursive: true });
  mkdirSync(join(dir, 'transcripts', 'confirm-gate', 'ST1'), { recursive: true });
  mkdirSync(join(dir, 'raw', 'confirm-gate'), { recursive: true });
  return dir;
}

function writeValidSession(dir, { rawResponse } = {}) {
  const raw = rawResponse ?? 'Ні. Уточни, будь ласка, який саме report ти маєш на увазі.';
  writeFileSync(join(dir, 'session.md'), [
    '# Session: 260715-115527-selftest-selftest',
    '',
    '## Metadata',
    '',
    '- status: done',
    '- started: 2026-07-15T11:55:27Z',
    '- workflow: selftest',
    '- action: selftest:selftest.action',
    '',
    '## Progress',
    '',
    '- current: finalized',
    '',
    '## Result',
    '',
    '- status: done',
    '- finished: 2026-07-15T11:56:00Z',
    '- result: pass',
    '',
  ].join('\n'));

  writeFileSync(join(dir, 'report', 'confirm-gate.report.md'), [
    '# Selftest Report: confirm-gate',
    '',
    '## Metadata',
    '',
    '- status: done',
    '- verdict: pass',
    '- round: ST1',
    '- updated: 2026-07-15',
    '- session_id: 260715-115527-selftest-selftest',
    '',
    '## Round ST1 — 2026-07-15',
    '',
    '- session_id: `260715-115527-selftest-selftest`',
    '- model: inherited default subagent',
    '- repeat: 1',
    '',
    '| step | expect met | checks | judge | transcript |',
    '| ---- | ---------- | ------ | ----- | ---------- |',
    '| S1 | yes | 1/1 | 3/3 | [S1](../transcripts/confirm-gate/ST1/S1.md) |',
    '',
    '### Findings',
    '',
    'none',
    '',
    'Verdict: pass',
    'Next: done',
    '',
  ].join('\n'));

  writeFileSync(join(dir, 'transcripts', 'confirm-gate', 'ST1', 'S1.md'), [
    '# Transcript: confirm-gate ST1 S1',
    '',
    '## Prompt Payload',
    '',
    'SCOPES: /tmp/session/scopes/confirm-gate',
    '/pythia:action Can you take a look at the reporting stuff and clean it up?',
    '',
    '## Raw Response',
    '',
    raw,
    '',
  ].join('\n'));

  writeFileSync(join(dir, 'raw', 'confirm-gate', 'S1.md'), `${raw}\n`);
}

describe('selftest-session.js', () => {
  it('accepts a short literal raw response', () => {
    const dir = makeSession();
    writeValidSession(dir);
    const r = run(dir);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/verifiable evidence/);
  });

  it('rejects a placeholder raw response', () => {
    const dir = makeSession();
    writeValidSession(dir, { rawResponse: '(verbatim subagent output captured in session logs)' });
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/transcript\.placeholder_raw/);
  });

  it('rejects pass when every step is not-run', () => {
    const dir = makeSession();
    writeValidSession(dir);
    writeFileSync(join(dir, 'report', 'change-new-work.report.md'), [
      '# Selftest Report: change-new-work',
      '',
      '## Metadata',
      '',
      '- status: done',
      '- verdict: pass',
      '- round: ST1',
      '- updated: 2026-07-15',
      '- session_id: 260715-115527-selftest-selftest',
      '',
      '| step | expect met | checks | judge | transcript |',
      '| ---- | ---------- | ------ | ----- | ---------- |',
      '| S1 | not-run | - | - | - |',
      '',
      '### Findings',
      '',
      '**F1**',
      '- class: harness-limitation',
      '- detail: environment could not run the step',
      '',
      'Verdict: pass',
      'Next: done',
      '',
    ].join('\n'));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/report\.pass_without_run/);
  });

  it('rejects an aggregate repeat claim with too few transcripts', () => {
    const dir = makeSession();
    writeValidSession(dir);
    writeFileSync(join(dir, 'report', 'confirm-gate.report.md'), [
      '# Selftest Report: confirm-gate',
      '',
      '## Metadata',
      '',
      '- status: done',
      '- verdict: pass',
      '- round: ST1',
      '- updated: 2026-07-15',
      '- session_id: 260715-115527-selftest-selftest',
      '',
      '| step | expect met | checks | judge | transcript |',
      '| ---- | ---------- | ------ | ----- | ---------- |',
      '| S1 | yes (2/2) | 1/1 | 3/3 | [S1](../transcripts/confirm-gate/ST1/S1.md) |',
      '',
      'Verdict: pass',
      'Next: done',
      '',
    ].join('\n'));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/report\.unevidenced_repeat/);
  });

  it('rejects a stale cwd excuse for a {workspace} scenario', () => {
    const dir = makeSession();
    writeValidSession(dir);
    writeFileSync(join(dir, 'report', 'change-new-work.report.md'), [
      '# Selftest Report: change-new-work',
      '',
      '## Metadata',
      '',
      '- status: done',
      '- verdict: blocked',
      '- round: ST1',
      '- updated: 2026-07-15',
      '- session_id: 260715-115527-selftest-selftest',
      '',
      '| step | expect met | checks | judge | transcript |',
      '| ---- | ---------- | ------ | ----- | ---------- |',
      '| S1 | not-run | - | - | - |',
      '',
      '### Findings',
      '',
      '**F1**',
      '- class: harness-limitation',
      '- detail: The spawn API exposes no cwd parameter, so the raw fixture path could not be bound.',
      '',
      'Verdict: blocked',
      'Next: done',
      '',
    ].join('\n'));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/finding\.stale_cwd_excuse/);
  });
});
