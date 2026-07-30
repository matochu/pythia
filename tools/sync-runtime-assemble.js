#!/usr/bin/env node
/**
 * Canonical tools → `.pythia/runtime` materialize (same path as install/update hooks).
 * Usage (from repo root): node tools/sync-runtime-assemble.js
 * npm script: sync:runtime
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { materializeHookRuntime } from './lib/materialize-runtime.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hooksSource = join(root, 'tools/hooks');

if (!existsSync(hooksSource)) {
  console.error('sync-runtime: tools/hooks missing');
  process.exit(1);
}

const hooksDir = materializeHookRuntime(root, root, false);
if (!hooksDir) {
  console.error('sync-runtime: materializeHookRuntime returned null');
  process.exit(1);
}
console.log('sync-runtime: materialized tools → .pythia/runtime (lib, checks, hooks, CLI)');
