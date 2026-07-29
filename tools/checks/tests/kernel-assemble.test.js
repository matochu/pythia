import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, cpSync, appendFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { assemble } from '../../lib/kernel-assemble/index.js';
import { computeClosureDigest } from '../../lib/kernel-assemble/digest.js';
import { extractMarkdownHeadings } from '../../lib/kernel-assemble/bundle.js';
import { parseManifestMetadata, parseRegistry } from '../../lib/kernel-assemble/registry.js';

const cli = resolve('tools/kernel-assemble.js');
const repoRoot = resolve('.');

let root;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function runCli(args, cwd = repoRoot) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    cwd,
  });
}

describe('kernel-assemble — live tree', () => {
  it('returns structured closure for change:change.workflow + core:develop', () => {
    const r = runCli([
      'assemble',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.staticLayers).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(out.runtimeLayersExcluded).toEqual([8, 9]);
    expect(out.assemblyStandard).toBe('meta:links.standard#Assembly');
    expect(out.closureDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(out.packet.packetDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(out.bundleDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(out.tokenEstimate.method).toBe('utf8_bytes_div_4');
    expect(out.tokenEstimate.static.fileCount).toBe(out.files.length);
    expect(out.tokenEstimate.packet.fileCount).toBe(out.packet.items.length);
    expect(out.tokenEstimate.fileCount).toBe(out.files.length + out.packet.items.length);
    // P9: JSON indexes are body-free; exactly one bundle string carries bodies
    expect(out.files.every((f) => f.content === undefined)).toBe(true);
    expect(out.packet.items.every((p) => p.content === undefined)).toBe(true);
    expect(typeof out.bundle).toBe('string');
    expect(out.bundle).toContain('<<<BEGIN kind=static source=');
    expect(out.bundle).toContain('<<<BEGIN kind=packet source=');
    expect(out.toc == null || typeof out.toc === 'string').toBe(true);
    expect(typeof out.toc).toBe('string');
    expect(out.toc).toMatch(/^# toc:/);
    expect(out.assemblyConfigPath).toBeUndefined();
    expect(out.files.every((f) => (
      f.source === f.path
      && f.anchor === 'file'
      && f.selection === 'whole-file'
      && typeof f.digest === 'string'
      && f.digest.startsWith('sha256:')
    ))).toBe(true);
    expect(out.packet.items.some((i) => i.source === 'plan/assemble-reader.plan.md')).toBe(true);
    expect(out.packet.items[0].selection).toBe('whole-file');
    expect(out.packet.items[0].optimized).toBe(false);
    expect(out.files.some((f) => f.role === 'workflow' && f.path.endsWith('change.workflow.md'))).toBe(true);
  });

  it('defaults assemble to delimiter-framed text with digests in the header', () => {
    const r = runCli([
      'assemble',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^# kernel-assemble /);
    expect(r.stdout).toContain('# closureDigest: sha256:');
    expect(r.stdout).toContain('# bundleDigest: sha256:');
    expect(r.stdout).toContain('# toc:');
    expect(r.stdout).toContain('<<<BEGIN kind=static source=');
    expect(r.stdout).toContain('<<<BEGIN kind=packet source=');
    expect(r.stdout.trimStart().startsWith('{')).toBe(false);
  });

  it('list/explain helpers work without replacing assemble', () => {
    const list = runCli([
      'list',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(list.status).toBe(0);
    const listed = JSON.parse(list.stdout);
    expect(listed.sources.every((s) => s.content === undefined)).toBe(true);
    expect(listed.bundleDigest).toMatch(/^sha256:/);

    const explain = runCli([
      'explain',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(explain.status).toBe(0);
    expect(JSON.parse(explain.stdout).sources[0].inclusion).toMatch(/assembly layer/);
  });

  it('closures differ across change / meta / spike for the same action', () => {
    const digests = {};
    for (const wf of ['change:change.workflow', 'meta:meta.workflow', 'spike:spike.workflow']) {
      const r = runCli([
        'assemble',
        'core:develop.action',
        'kernel-plugin-architecture/assemble-reader',
        '--workflow', wf,
        '--format', 'json',
      ]);
      expect(r.status, r.stderr).toBe(0);
      digests[wf] = JSON.parse(r.stdout).closureDigest;
    }
    expect(digests['change:change.workflow']).not.toBe(digests['meta:meta.workflow']);
    expect(digests['change:change.workflow']).not.toBe(digests['spike:spike.workflow']);
    expect(digests['meta:meta.workflow']).not.toBe(digests['spike:spike.workflow']);
  });

  it('digest is stable across two runs and changes when a closure file changes', () => {
    const a = runCli([
      'assemble',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    const b = runCli([
      'assemble',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(JSON.parse(a.stdout).closureDigest).toBe(JSON.parse(b.stdout).closureDigest);
    expect(JSON.parse(a.stdout).bundleDigest).toBe(JSON.parse(b.stdout).bundleDigest);

    const files = JSON.parse(a.stdout).files.map((f) => ({
      rel: f.path,
      abs: join(repoRoot, f.path),
    }));
    const d1 = computeClosureDigest(files);
    expect(d1).toBe(JSON.parse(a.stdout).closureDigest);

    // Mutating content of a tracked file changes digest (in-memory override)
    const d2 = computeClosureDigest(files.map((f, i) => (
      i === 0 ? { ...f, content: readFileSync(f.abs, 'utf8') + '\n# touch\n' } : f
    )));
    expect(d2).not.toBe(d1);
  });

  it('rejects bare action / workflow identity', () => {
    const r = runCli([
      'assemble',
      'develop',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change',
      '--format', 'json',
    ]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/action_unqualified|fully qualified/);
  });

  it('rejects extra positional arguments and unsupported formats', () => {
    const extra = runCli([
      'assemble',
      'core:develop.action', 'kernel-plugin-architecture/assemble-reader', 'extra',
      '--workflow', 'change:change.workflow', '--format', 'json',
    ]);
    expect(extra.status).toBe(2);
    expect(extra.stdout).toBe('');
    expect(extra.stderr).toMatch(/exactly/);

    const format = runCli([
      'assemble',
      'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow', '--format', 'yaml',
    ]);
    expect(format.status).toBe(2);
    expect(format.stdout).toBe('');
    expect(format.stderr).toMatch(/must be json or text/);
  });

  it('rejects an action that is not part of the selected workflow', () => {
    const r = runCli([
      'assemble',
      'meta:meta-check.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow', '--format', 'json',
    ]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/workflow.action_not_member/);
  });

  it('rejects unsafe scope and track slugs', () => {
    const r = runCli([
      'assemble',
      'core:develop.action', './assemble-reader',
      '--workflow', 'meta:meta.workflow', '--format', 'json',
    ]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/scope_track_invalid/);
  });

  it('code-review packet includes prior review as whole-file when present', () => {
    const r = runCli([
      'assemble',
      'change:code-review.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    const prior = out.packet.items.find((i) => i.source === 'develop/assemble-reader.code-review.md');
    expect(prior).toBeTruthy();
    expect(prior.selection).toBe('whole-file');
    expect(prior.optimized).toBe(false);
    expect(out.bundle).toContain('<<<BEGIN kind=packet source=develop/assemble-reader.code-review.md');
  });

  it('built-in whole-file + TOC with no assembly.json assets', () => {
    const r = runCli([
      'assemble',
      'core:develop.action',
      'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.toc).toMatch(/^# toc:/);
    expect(out.packet.items.every((i) => i.selection === 'whole-file')).toBe(true);
    expect(out.assemblyConfigPath).toBeUndefined();
    expect(existsSync(join(repoRoot, '.pythia', 'config', 'assembly.json'))).toBe(false);
    expect(existsSync(join(repoRoot, 'assets', 'base', 'config', 'assembly.json'))).toBe(false);
  });

  it('instructions is track-independent; inputs list/read are manifest-driven', () => {
    const a = runCli([
      'instructions', 'core:develop.action',
      '--workflow', 'change:change.workflow',
    ]);
    const b = runCli([
      'instructions', 'core:develop.action',
      '--workflow', 'change:change.workflow',
    ]);
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    expect(a.stdout).toBe(b.stdout);
    expect(a.stdout).toContain('# instructionsDigest:');
    expect(a.stdout).toContain('<<<BEGIN kind=static');
    expect(a.stdout).not.toContain('<<<BEGIN kind=packet');

    const withTrack = runCli([
      'instructions', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(withTrack.status).toBe(2);
    expect(withTrack.stdout).toBe('');

    const listed = runCli([
      'inputs', 'list', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(listed.status, listed.stderr).toBe(0);
    const manifest = JSON.parse(listed.stdout);
    expect(manifest.inputs.every((i) => i.content === undefined)).toBe(true);
    expect(manifest.inputs.length).toBeGreaterThan(0);
    expect(manifest.manifestDigest).toMatch(/^sha256:/);
    const first = manifest.inputs[0];

    const one = runCli([
      'inputs', 'read', first.inputId, 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(one.status, one.stderr).toBe(0);
    expect(one.stdout).toContain(`# inputId: ${first.inputId}`);
    expect(one.stdout).toContain('<<<BEGIN kind=packet');

    const forged = runCli([
      'inputs', 'read', 'inp_deadbeefdeadbeef', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(forged.status).toBe(1);
    expect(forged.stdout).toBe('');
    expect(forged.stderr).toMatch(/inputs\.id_unknown/);
    expect(forged.stderr).toMatch(/inputs list/);
    expect(forged.stderr).toMatch(/manifestDigest:/);
  });

  it('snapshot-bound inputId rejects stale id after content change', () => {
    const scopes = mkdtempSync(join(tmpdir(), 'pythia-stale-id-'));
    const src = join(repoRoot, '.pythia', 'scopes', 'kernel-plugin-architecture');
    const dst = join(scopes, 'kernel-plugin-architecture');
    cpSync(src, dst, { recursive: true });
    try {
      const listed = runCli([
        'inputs', 'list', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
        '--workflow', 'change:change.workflow',
        '--scopes', scopes,
      ]);
      expect(listed.status, listed.stderr).toBe(0);
      const manifest = JSON.parse(listed.stdout);
      expect(manifest.inputs.length).toBeGreaterThan(0);
      const target = manifest.inputs[0];
      const staleId = target.inputId;

      appendFileSync(
        join(dst, target.source),
        `\n# stale-id-test ${Date.now()}\n`,
      );

      const stale = runCli([
        'inputs', 'read', staleId, 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
        '--workflow', 'change:change.workflow',
        '--scopes', scopes,
      ]);
      expect(stale.status).toBe(1);
      expect(stale.stdout).toBe('');
      expect(stale.stderr).toMatch(/inputs\.id_unknown/);
      expect(stale.stderr).toMatch(/inputs list/);
      expect(stale.stderr).toMatch(/manifestDigest:/);

      const freshList = runCli([
        'inputs', 'list', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
        '--workflow', 'change:change.workflow',
        '--scopes', scopes,
      ]);
      expect(freshList.status, freshList.stderr).toBe(0);
      const fresh = JSON.parse(freshList.stdout).inputs.find((i) => i.source === target.source);
      expect(fresh.inputId).not.toBe(staleId);
      const ok = runCli([
        'inputs', 'read', fresh.inputId, 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
        '--workflow', 'change:change.workflow',
        '--scopes', scopes,
      ]);
      expect(ok.status, ok.stderr).toBe(0);
    } finally {
      rmSync(scopes, { recursive: true, force: true });
    }
  });

  it('JSON aliases instructionsDigest/manifestDigest match canonical digests', () => {
    const instr = runCli([
      'instructions', 'core:develop.action',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    const full = runCli([
      'assemble', 'core:develop.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(instr.status, instr.stderr).toBe(0);
    expect(full.status, full.stderr).toBe(0);
    const i = JSON.parse(instr.stdout);
    const f = JSON.parse(full.stdout);
    expect(i.instructionsDigest).toBe(i.closureDigest);
    expect(f.instructionsDigest).toBe(f.closureDigest);
    expect(f.manifestDigest).toBe(f.packetDigest);
    expect(i.instructionsDigest).toBe(f.instructionsDigest);
  });

  it('inputs read JSON keeps full-manifest digest after inputId filter', () => {
    const listed = runCli([
      'inputs', 'list', 'change:code-review.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
    ]);
    expect(listed.status, listed.stderr).toBe(0);
    const manifest = JSON.parse(listed.stdout);
    expect(manifest.inputs.length).toBeGreaterThan(1);
    const first = manifest.inputs[0];
    const one = runCli([
      'inputs', 'read', first.inputId, 'change:code-review.action', 'kernel-plugin-architecture/assemble-reader',
      '--workflow', 'change:change.workflow',
      '--format', 'json',
    ]);
    expect(one.status, one.stderr).toBe(0);
    const out = JSON.parse(one.stdout);
    expect(out.manifestDigest).toBe(manifest.manifestDigest);
    expect(out.packetDigest).toBe(manifest.packetDigest);
    expect(out.inputId).toBe(first.inputId);
  });

  it('assemble equals ordered composition of instructions + full inputs', () => {
    const scopeTrack = 'kernel-plugin-architecture/assemble-reader';
    const wf = ['--workflow', 'change:change.workflow'];
    const full = runCli(['assemble', 'core:develop.action', scopeTrack, ...wf, '--format', 'json']);
    const instr = runCli(['instructions', 'core:develop.action', ...wf, '--format', 'json']);
    const inputs = runCli(['inputs', 'list', 'core:develop.action', scopeTrack, ...wf]);
    expect(full.status, full.stderr).toBe(0);
    expect(instr.status, instr.stderr).toBe(0);
    expect(inputs.status, inputs.stderr).toBe(0);
    const fullOut = JSON.parse(full.stdout);
    const instrOut = JSON.parse(instr.stdout);
    const listOut = JSON.parse(inputs.stdout);
    expect(instrOut.closureDigest).toBe(fullOut.closureDigest);
    expect(listOut.manifestDigest).toBe(fullOut.packetDigest);
    // Rebuild inputs bodies via read and compare packet sources
    expect(listOut.inputs.map((i) => i.source).sort())
      .toEqual(fullOut.packet.items.map((i) => i.source).sort());
    expect(fullOut.bundle).toContain('<<<BEGIN kind=static');
    expect(fullOut.bundle).toContain('<<<BEGIN kind=packet');
    expect(instrOut.bundle).toContain('<<<BEGIN kind=static');
    expect(instrOut.bundle).not.toContain('<<<BEGIN kind=packet');
  });
});

describe('kernel-assemble — fixture scopes / malformed edges', () => {
  function seedMiniKernel() {
    root = mkdtempSync(join(tmpdir(), 'pythia-assemble-'));
    const kernel = join(root, '.pythia', 'kernel');
    const scopes = join(root, '.pythia', 'scopes');
    mkdirSync(join(root, '.pythia', 'config'), { recursive: true });
    mkdirSync(kernel, { recursive: true });
    writeFileSync(join(root, '.pythia', 'config', 'paths.md'), `# paths
## Kernel
- .pythia/kernel
## Scopes
- .pythia/scopes
`);
    writeFileSync(join(root, '.pythia', 'manifest.json'), '{}\n');
    writeFileSync(join(kernel, 'registry.md'), `# reg
## Metadata
- updated: 2026-07-28

meta
demo
`);
    mkdirSync(join(kernel, 'meta'), { recursive: true });
    writeFileSync(join(kernel, 'meta', 'meta.plugin.md'), `# Plugin: meta
## Metadata
- depends-on: []
- provides: [model]
`);
    mkdirSync(join(kernel, 'demo'), { recursive: true });
    writeFileSync(join(kernel, 'demo', 'demo.plugin.md'), `# Plugin: demo
## Metadata
- depends-on: [meta, missing-ns]
`);
    writeFileSync(join(kernel, 'demo', 'demo.workflow.md'), `# Workflow
\`\`\`workflow
id: demo
actions: [demo:work.action]
entry: demo:work.action
\`\`\`
`);
    writeFileSync(join(kernel, 'demo', 'work.action.md'), `# Action
\`\`\`action
id: work
reads: [plan/{track}.plan.md?]
writes: develop/{track}.develop.md
\`\`\`
`);
    writeFileSync(join(kernel, 'demo', 'work.template.md'), '# tmpl\n');
    mkdirSync(join(scopes, 's1', 'plan'), { recursive: true });
    writeFileSync(join(scopes, 's1', 'plan', 't1.plan.md'), '# plan\n');
    mkdirSync(join(scopes, 's2', 'plan'), { recursive: true });
    writeFileSync(join(scopes, 's2', 'plan', 't2.plan.md'), '# other\n');
    return { kernel, scopes };
  }

  it('names dependent + enabled set on broken depends-on', () => {
    seedMiniKernel();
    const result = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
    });
    expect(result.ok).toBe(false);
    const edge = result.errors.find((e) => e.code === 'depends_on.not_enabled');
    expect(edge).toBeTruthy();
    expect(edge.dependent).toBe('demo');
    expect(edge.enabled).toContain('meta');
    expect(edge.message).toMatch(/missing-ns/);
  });

  it('two tracks yield distinct packets with the same static closure', () => {
    const { kernel } = seedMiniKernel();
    // Fix demo depends-on so assembly succeeds
    writeFileSync(join(kernel, 'demo', 'demo.plugin.md'), `# Plugin: demo
## Metadata
- depends-on: [meta]
`);
    const a = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
    });
    const b = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's2',
      track: 't2',
    });
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.closureDigest).toBe(b.closureDigest);
    expect(a.packet.packetDigest).not.toBe(b.packet.packetDigest);
    expect(a.packet.items.map((i) => i.source)).toEqual(['plan/t1.plan.md']);
    expect(b.packet.items.map((i) => i.source)).toEqual(['plan/t2.plan.md']);
    expect(a.bundle.text).toContain('<<<BEGIN kind=static');
    expect(a.bundle.text).toContain('<<<BEGIN kind=packet');
    expect(a.toc).toMatch(/^# toc:/);
  });

  it('optional prior code-review packet appears only when the file exists', () => {
    const { kernel, scopes } = seedMiniKernel();
    writeFileSync(join(kernel, 'demo', 'demo.plugin.md'), `# Plugin: demo
## Metadata
- depends-on: [meta]
`);
    writeFileSync(join(kernel, 'demo', 'work.action.md'), `# Action
\`\`\`action
id: work
reads: [plan/{track}.plan.md?, develop/{track}.code-review.md?]
writes: develop/{track}.develop.md
\`\`\`
`);
    const without = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
    });
    expect(without.ok).toBe(true);
    expect(without.packet.items.map((i) => i.source)).toEqual(['plan/t1.plan.md']);
    expect(without.toc).toMatch(/^# toc:/);

    mkdirSync(join(scopes, 's1', 'develop'), { recursive: true });
    writeFileSync(join(scopes, 's1', 'develop', 't1.code-review.md'), '# prior review\n');
    const withPrior = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
    });
    expect(withPrior.ok).toBe(true);
    expect(withPrior.packet.items.map((i) => i.source).sort()).toEqual([
      'develop/t1.code-review.md',
      'plan/t1.plan.md',
    ]);
    expect(withPrior.packet.items.every((i) => i.selection === 'whole-file')).toBe(true);
  });

  it('path escape in reads is a hard error', () => {
    const { kernel } = seedMiniKernel();
    writeFileSync(join(kernel, 'demo', 'demo.plugin.md'), `# Plugin: demo
## Metadata
- depends-on: [meta]
`);
    writeFileSync(join(kernel, 'demo', 'work.action.md'), `# Action
\`\`\`action
id: work
reads: [../../etc/passwd]
writes: develop/{track}.develop.md
\`\`\`
`);
    const result = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
    });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'packet.path_escape')).toBe(true);
  });

  it('injected --scopes root is honored', () => {
    const { kernel, scopes } = seedMiniKernel();
    writeFileSync(join(kernel, 'demo', 'demo.plugin.md'), `# Plugin: demo
## Metadata
- depends-on: [meta]
`);
    const altScopes = join(root, 'alt-scopes');
    mkdirSync(join(altScopes, 's1', 'plan'), { recursive: true });
    writeFileSync(join(altScopes, 's1', 'plan', 't1.plan.md'), '# injected\n');
    const result = assemble({
      root,
      action: 'demo:work.action',
      workflow: 'demo:demo.workflow',
      scopeId: 's1',
      track: 't1',
      scopesRoot: altScopes,
    });
    expect(result.ok).toBe(true);
    expect(result.request.scopesRoot).toBe(resolve(altScopes));
    expect(result.packet.items[0].digest).toBeTruthy();
    // default scopes plan must not be used
    expect(existsSync(join(scopes, 's1', 'plan', 't1.plan.md'))).toBe(true);
  });
});

describe('registry helpers', () => {
  it('parses hyphenated manifest keys', () => {
    const fields = parseManifestMetadata(`## Metadata\n\n- depends-on: [core, meta]\n- provides: [model]\n`);
    expect(fields.get('depends-on')).toBe('[core, meta]');
    expect(fields.get('provides')).toBe('[model]');
  });

  it('parseRegistry skips metadata bullets', () => {
    expect(parseRegistry(`## Metadata\n- updated: 1\n\nmeta\ncore\n`)).toEqual(['meta', 'core']);
  });
});

describe('inputs read --section', () => {
  const ACTION = 'change:code-review.action';
  const SCOPE_TRACK = 'kernel-plugin-architecture/assemble-reader';
  const WORKFLOW = 'change:change.workflow';

  function listInputs() {
    const r = runCli(['inputs', 'list', ACTION, SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    expect(r.status).toBe(0);
    return JSON.parse(r.stdout);
  }

  it('returns one section by contains-match query', () => {
    const manifest = listInputs();
    const developItem = manifest.inputs.find((i) => i.source.includes('develop.md'));
    expect(developItem).toBeTruthy();

    const read = runCli([
      'inputs', 'read', developItem.inputId, ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Metadata', '--format', 'json',
    ]);
    expect(read.status).toBe(0);
    const result = JSON.parse(read.stdout);
    expect(result.ok).toBe(true);
    expect(result.selections).toHaveLength(1);
    expect(result.selections[0].heading).toBe('Metadata');
    expect(result.selections[0].selection).toBe('section:Metadata');
    expect(result.selections[0].content).toContain('status:');
    expect(result.selections[0].query).toBe('Metadata');
    expect(result.manifest).toBeInstanceOf(Array);
    expect(result.manifest.length).toBeGreaterThan(0);
    expect(result.manifest[0].inputId).toBeTruthy();
    expect(result.manifest[0].content).toBeUndefined();
    expect(result.manifestDigest).toBe(manifest.manifestDigest);
    expect(result.selections[0].digest).not.toBe(developItem.digest);
  });

  it('fails closed on ambiguous section query', () => {
    const manifest = listInputs();
    const developItem = manifest.inputs.find((i) => i.source.includes('develop.md'));

    const read = runCli([
      'inputs', 'read', developItem.inputId, ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Round', '--format', 'json',
    ]);
    expect(read.status).toBe(1);
    expect(read.stdout).toBe('');
    expect(read.stderr).toContain('section_ambiguous');
  });

  it('fails closed on missing section query', () => {
    const manifest = listInputs();
    const developItem = manifest.inputs.find((i) => i.source.includes('develop.md'));

    const read = runCli([
      'inputs', 'read', developItem.inputId, ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'NonExistentSectionXYZ', '--format', 'json',
    ]);
    expect(read.status).toBe(1);
    expect(read.stdout).toBe('');
    expect(read.stderr).toContain('section_missing');
  });

  it('text mode shows section header comment', () => {
    const manifest = listInputs();
    const developItem = manifest.inputs.find((i) => i.source.includes('develop.md'));

    const read = runCli([
      'inputs', 'read', developItem.inputId, ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Metadata',
    ]);
    expect(read.status).toBe(0);
    expect(read.stdout).toContain('# sections: Metadata');
    expect(read.stdout).toContain('selection=section:Metadata');
    expect(read.stdout).toContain('# --- manifest ---');
    expect(read.stdout).toContain('# --- end manifest ---');
  });

  it('Acceptance section on plan via core:develop.action', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    expect(r.status).toBe(0);
    const manifest = JSON.parse(r.stdout);
    const planItem = manifest.inputs.find((i) => i.source.includes('plan'));
    expect(planItem).toBeTruthy();

    const read = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance', '--format', 'json',
    ]);
    expect(read.status).toBe(0);
    const result = JSON.parse(read.stdout);
    expect(result.selections).toHaveLength(1);
    expect(result.selections[0].heading).toBe('Acceptance');
    expect(result.selections[0].content).toContain('- [');
    expect(result.manifest).toBeInstanceOf(Array);
  });

  it('multi-section returns selections in argument order with manifest', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    const manifest = JSON.parse(r.stdout);
    const planItem = manifest.inputs.find((i) => i.source.includes('plan'));
    expect(planItem).toBeTruthy();

    const read = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance', '--section', 'Out of scope', '--format', 'json',
    ]);
    expect(read.status).toBe(0);
    const result = JSON.parse(read.stdout);
    expect(result.selections).toHaveLength(2);
    expect(result.selections[0].heading).toBe('Acceptance');
    expect(result.selections[1].heading).toBe('Out of scope');
    expect(result.manifest).toBeInstanceOf(Array);
    expect(result.manifest.length).toBeGreaterThan(0);
    expect(result.manifest[0].content).toBeUndefined();
    expect(result.manifestDigest).toBe(manifest.manifestDigest);
  });

  it('rejects duplicate --section queries', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    const manifest = JSON.parse(r.stdout);
    const planItem = manifest.inputs.find((i) => i.source.includes('plan'));

    const read = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance', '--section', 'acceptance', '--format', 'json',
    ]);
    expect(read.status).toBe(1);
    expect(read.stdout).toBe('');
    expect(read.stderr).toContain('duplicate_query');
  });

  it('one valid + one invalid section fails entirely', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    const manifest = JSON.parse(r.stdout);
    const planItem = manifest.inputs.find((i) => i.source.includes('plan'));

    const read = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance', '--section', 'NoSuchXYZ', '--format', 'json',
    ]);
    expect(read.status).toBe(1);
    expect(read.stdout).toBe('');
  });

  it('whole-file read includes body-free manifest', () => {
    const r = runCli(['inputs', 'list', ACTION, SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    const manifest = JSON.parse(r.stdout);
    const item = manifest.inputs[0];

    const read = runCli([
      'inputs', 'read', item.inputId, ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--format', 'json',
    ]);
    expect(read.status).toBe(0);
    const result = JSON.parse(read.stdout);
    expect(result.manifest).toBeInstanceOf(Array);
    expect(result.manifest.length).toBeGreaterThan(0);
    expect(result.manifest[0].content).toBeUndefined();
    expect(result.manifest[0].inputId).toBeTruthy();
    expect(result.manifestDigest).toBe(manifest.manifestDigest);
    expect(result.content).toBeTruthy();
    expect(result.selections).toBeUndefined();
  });
});

describe('inputs read — artifact metadata envelope (P16)', () => {
  const ACTION = 'change:code-review.action';
  const SCOPE_TRACK = 'kernel-plugin-architecture/assemble-reader';
  const WORKFLOW = 'change:change.workflow';

  function listInputs(action = ACTION) {
    const r = runCli(['inputs', 'list', action, SCOPE_TRACK, '--workflow', WORKFLOW, '--format', 'json']);
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  }

  it('inputs list exposes compact metadata map or null', () => {
    const manifest = listInputs();
    expect(manifest.inputs.length).toBeGreaterThan(0);
    for (const i of manifest.inputs) {
      expect(i).toHaveProperty('metadata');
      if (i.metadata !== null) {
        expect(typeof i.metadata).toBe('object');
        expect(i.metadata.content).toBeUndefined();
      }
    }
    const withMeta = manifest.inputs.filter((i) => i.metadata !== null);
    expect(withMeta.length).toBeGreaterThan(0);
    expect(withMeta[0].metadata.status).toBeTruthy();
  });

  it('whole-file and section reads return artifactMetadata envelope once', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW]);
    const manifest = JSON.parse(r.stdout);
    const planItem = manifest.inputs.find((i) => i.source.includes('plan'));
    expect(planItem?.metadata).toBeTruthy();

    const whole = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--format', 'json',
    ]);
    expect(whole.status).toBe(0);
    const w = JSON.parse(whole.stdout);
    expect(w.artifactMetadata).toEqual(planItem.metadata);
    expect(w.metadataContent).toContain('## Metadata');
    expect(w.metadataDigest).toMatch(/^sha256:/);
    expect(w.selections).toBeUndefined();

    const section = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance', '--section', 'Out of scope', '--format', 'json',
    ]);
    expect(section.status).toBe(0);
    const s = JSON.parse(section.stdout);
    expect(s.artifactMetadata).toEqual(planItem.metadata);
    expect(s.selections).toHaveLength(2);
    expect(s.selections.every((x) => x.heading !== 'Metadata')).toBe(true);
    expect(s.manifestDigest).toBe(manifest.manifestDigest);
  });

  it('text mode emits kind=metadata frame before body', () => {
    const r = runCli(['inputs', 'list', 'core:develop.action', SCOPE_TRACK, '--workflow', WORKFLOW]);
    const planItem = JSON.parse(r.stdout).inputs.find((i) => i.source.includes('plan'));
    const text = runCli([
      'inputs', 'read', planItem.inputId, 'core:develop.action', SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'Acceptance',
    ]);
    expect(text.status).toBe(0);
    expect(text.stdout).toContain('kind=metadata');
    expect(text.stdout.indexOf('kind=metadata')).toBeLessThan(text.stdout.indexOf('kind=packet'));
  });

  it('develop and code-review artifacts expose metadata in list', () => {
    const cr = listInputs('change:code-review.action');
    const develop = cr.inputs.find((i) => i.source.includes('develop.md'));
    const review = cr.inputs.find((i) => i.source.includes('code-review.md'));
    expect(develop?.metadata).toBeTruthy();
    expect(review?.metadata).toBeTruthy();
  });
});

describe('inputs read — heading indexes (P17)', () => {
  const DEV_ACTION = 'core:develop.action';
  const CR_ACTION = 'change:code-review.action';
  const SCOPE_TRACK = 'kernel-plugin-architecture/assemble-reader';
  const WORKFLOW = 'change:change.workflow';

  function listInputs(action = DEV_ACTION) {
    const r = runCli(['inputs', 'list', action, SCOPE_TRACK, '--workflow', WORKFLOW]);
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  }

  it('inputs list exposes ordered headings[] with level/text/anchor/parent', () => {
    const manifest = listInputs(CR_ACTION);
    const develop = manifest.inputs.find((i) => i.source.includes('develop.md'));
    expect(develop?.headings?.length).toBeGreaterThan(0);
    for (const h of develop.headings) {
      expect(h).toMatchObject({
        level: expect.any(Number),
        text: expect.any(String),
        anchor: expect.any(String),
      });
      expect(h).toHaveProperty('parent');
    }
    const roundHeadings = develop.headings.filter((h) => /^Round D\d+/.test(h.text));
    expect(roundHeadings.length).toBeGreaterThan(1);
    const d19 = roundHeadings.find((h) => h.text.includes('D19'));
    expect(d19).toBeTruthy();
    expect(develop.headingsDigest).toMatch(/^sha256:/);
  });

  it('list headings match read --headings for the same input', () => {
    const manifest = listInputs(DEV_ACTION);
    const plan = manifest.inputs.find((i) => i.source.includes('plan'));
    expect(plan?.headings?.length).toBeGreaterThan(0);
    const read = runCli([
      'inputs', 'read', plan.inputId, DEV_ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--headings', '--format', 'json',
    ]);
    expect(read.status).toBe(0);
    const body = JSON.parse(read.stdout);
    expect(body.headings).toEqual(plan.headings);
    expect(body.headingsDigest).toBe(plan.headingsDigest);
    expect(body.content).toBeUndefined();
    expect(body.selections).toBeUndefined();
    expect(body.manifestDigest).toBe(manifest.manifestDigest);
  });

  it('heading index exposes Round D19 even when metadata.round lags body rounds', () => {
    const manifest = listInputs(CR_ACTION);
    const develop = manifest.inputs.find((i) => i.source.includes('develop.md'));
    expect(develop.metadata?.round).toBeTruthy();
    const d19Heading = develop.headings.find((h) => h.text === 'Round D19 — 2026-07-29');
    expect(d19Heading).toBeTruthy();
    const d20Heading = develop.headings.find((h) => h.text === 'Round D20 — 2026-07-29');
    expect(d20Heading).toBeTruthy();
    const section = runCli([
      'inputs', 'read', develop.inputId, CR_ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--section', 'D19', '--format', 'json',
    ]);
    expect(section.status).toBe(0);
    const s = JSON.parse(section.stdout);
    expect(s.selections[0].heading).toContain('D19');
  });

  it('rejects --headings combined with --section', () => {
    const manifest = listInputs(DEV_ACTION);
    const item = manifest.inputs[0];
    const r = runCli([
      'inputs', 'read', item.inputId, DEV_ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--headings', '--section', 'Acceptance',
    ]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('read.headings_conflict');
  });

  it('text --headings emits kind=headings frame without packet body', () => {
    const manifest = listInputs(DEV_ACTION);
    const plan = manifest.inputs.find((i) => i.source.includes('plan'));
    const text = runCli([
      'inputs', 'read', plan.inputId, DEV_ACTION, SCOPE_TRACK,
      '--workflow', WORKFLOW, '--headings',
    ]);
    expect(text.status).toBe(0);
    expect(text.stdout).toContain('kind=headings');
    expect(text.stdout).not.toContain('kind=packet');
    expect(text.stdout).toContain('Step 14');
  });

  it('nested headings preserve parent anchors (D14 vs D140)', () => {
    const fixture = `# Test

## Round D14

### Sub D14

## Round D140

### Sub D140
`;
    const idx = extractMarkdownHeadings(fixture);
    const d14 = idx.find((h) => h.text === 'Round D14');
    const d140 = idx.find((h) => h.text === 'Round D140');
    const sub14 = idx.find((h) => h.text === 'Sub D14');
    const sub140 = idx.find((h) => h.text === 'Sub D140');
    expect(d14?.anchor).toBeTruthy();
    expect(d140?.anchor).toBeTruthy();
    expect(d140?.anchor).not.toBe(d14?.anchor);
    expect(sub14?.parent).toBe(d14?.anchor);
    expect(sub140?.parent).toBe(d140?.anchor);
    expect(sub14?.level).toBe(3);
  });
});

describe('kernel-assemble introspection', () => {
  it('answers plugins, resolve, deps, and workflow queries', () => {
    const plugins = runCli(['plugins']);
    expect(plugins.status).toBe(0);
    expect(JSON.parse(plugins.stdout).enabled).toEqual(['meta', 'core', 'change', 'spike', 'selftest']);

    const resolved = runCli(['resolve', 'core:develop.action']);
    expect(JSON.parse(resolved.stdout).path).toBe('.pythia/kernel/core/develop.action.md');

    const deps = runCli(['deps', 'core']);
    expect(JSON.parse(deps.stdout)).toMatchObject({ namespace: 'core', dependsOn: ['meta'], usedBy: ['change', 'spike', 'selftest'] });

    const workflow = runCli(['workflow', 'change:change.workflow']);
    expect(JSON.parse(workflow.stdout).actions).toContain('core:develop.action');
  });
});
