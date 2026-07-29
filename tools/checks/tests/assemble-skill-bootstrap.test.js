import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const checker = resolve('tools/checks/assemble-skill-bootstrap.js');

describe('assemble-skill-bootstrap.js', () => {
  it('passes for wired action + kernel skills and matching mirrors', () => {
    const r = spawnSync(process.execPath, [checker], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  });
});
