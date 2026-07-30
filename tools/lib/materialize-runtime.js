/**
 * Canonical materialize of tools → `.pythia/runtime` for hooks, checks, lib, and CLI.
 * Shared by workspace install/update and `npm run sync:runtime`.
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Ensure `.pythia/.gitignore` ignores generated runtime/backups/sessions.
 * @param {string} target - workspace root
 * @param {boolean} [dryRun]
 */
export function ensurePythiaGitignore(target, dryRun = false) {
  if (dryRun) return;
  const gitignorePath = join(target, '.pythia', '.gitignore');
  const required = `# Generated / local — not source of truth (tools/ is).
runtime/
backups/
.sessions/

# OS files
.DS_Store
runs/
`;
  if (
    !existsSync(gitignorePath)
    || !readFileSync(gitignorePath, 'utf8').includes('runtime/')
  ) {
    mkdirSync(dirname(gitignorePath), { recursive: true });
    writeFileSync(gitignorePath, required, 'utf8');
  }
}

/**
 * Replace-copy a directory tree, excluding tests folders.
 * @param {string} src
 * @param {string} dst
 */
function replaceTree(src, dst) {
  if (existsSync(dst)) rmSync(dst, { recursive: true, force: true });
  mkdirSync(dst, { recursive: true });
  cpSync(src, dst, {
    recursive: true,
    force: true,
    filter: (s) => !s.includes('/tests/') && !s.includes('/__tests__/'),
  });
}

/**
 * Materialize hook/check/lib/CLI runtime under `target/.pythia/runtime`.
 * @param {string} packageRoot - package or repo root that owns `tools/`
 * @param {string} target - workspace root receiving `.pythia/runtime`
 * @param {boolean} [dryRun]
 * @returns {string | null} absolute path to materialized hooks dir, or null on dry-run / missing hooks
 */
export function materializeHookRuntime(packageRoot, target, dryRun = false) {
  const libSourceDir = join(packageRoot, 'tools', 'lib');
  const checksSourceDir = join(packageRoot, 'tools', 'checks');
  const hooksSourceDir = join(packageRoot, 'tools', 'hooks');
  if (!existsSync(hooksSourceDir)) return null;

  if (dryRun) {
    console.log(
      '  [materialize] hook runtime → .pythia/runtime/{lib,checks,hooks,package-paths.md}',
    );
    return null;
  }

  const runtimeDir = join(target, '.pythia', 'runtime');
  for (const [src, dst] of [
    [libSourceDir, join(runtimeDir, 'lib')],
    [checksSourceDir, join(runtimeDir, 'checks')],
    [hooksSourceDir, join(runtimeDir, 'hooks')],
  ]) {
    if (existsSync(src)) replaceTree(src, dst);
  }

  const inputsStub = `#!/usr/bin/env node
import { main } from './lib/inputs-core.js';
main();
`;
  if (existsSync(join(packageRoot, 'tools', 'lib', 'inputs-core.js'))) {
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(join(runtimeDir, 'inputs.js'), inputsStub, 'utf8');
  }
  const assembleSource = join(packageRoot, 'tools', 'kernel-assemble.js');
  if (existsSync(assembleSource)) {
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(join(runtimeDir, 'kernel-assemble.js'), readFileSync(assembleSource, 'utf8'), 'utf8');
  }
  const packagePathsSrc = join(
    packageRoot,
    'assets',
    'base',
    'config',
    'paths.md',
  );
  if (existsSync(packagePathsSrc)) {
    mkdirSync(runtimeDir, { recursive: true });
    cpSync(packagePathsSrc, join(runtimeDir, 'package-paths.md'), {
      force: true,
    });
  }
  const contractRefSrc = join(
    packageRoot,
    'skills',
    'workflow',
    'references',
    'artifact-metadata.md',
  );
  if (existsSync(contractRefSrc)) {
    const contractDoc = readFileSync(contractRefSrc, 'utf8');
    const contractMatch = contractDoc.match(
      /```json artifact-metadata-contract\n([\s\S]*?)\n```/,
    );
    if (contractMatch) {
      mkdirSync(runtimeDir, { recursive: true });
      writeFileSync(
        join(runtimeDir, 'metadata-contract.json'),
        contractMatch[1],
        'utf8',
      );
    }
  }
  ensurePythiaGitignore(target, dryRun);
  return resolve(join(runtimeDir, 'hooks'));
}

/**
 * List relative paths under dir that should match between tools and runtime.
 * @param {string} absDir
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function listRuntimeMirrorRelPaths(absDir, prefix = '') {
  if (!existsSync(absDir)) return [];
  const out = [];
  for (const name of readdirSync(absDir, { withFileTypes: true })) {
    if (name.name === 'tests' || name.name === '__tests__') continue;
    const rel = prefix ? `${prefix}/${name.name}` : name.name;
    const abs = join(absDir, name.name);
    if (name.isDirectory()) {
      out.push(...listRuntimeMirrorRelPaths(abs, rel));
    } else if (name.isFile() && name.name.endsWith('.js')) {
      out.push(rel);
    }
  }
  return out.sort();
}
