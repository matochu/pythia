import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadZones, zone } from '../paths.js';
import { parseRegistry, loadManifest } from './registry.js';
import { parseQualifiedRef, resolveItemRef } from './resolve.js';

function roots(root) {
  const zones = loadZones(root);
  const k = zone(zones, 'Kernel')[0]?.path ?? '.pythia/kernel';
  return { kernel: join(root, k), kernelRel: k };
}

export function inspectPlugins(root) {
  const { kernel } = roots(root);
  const enabled = parseRegistry(readFileSync(join(kernel, 'registry.md'), 'utf8'));
  return { enabled, plugins: enabled.map((ns) => loadManifest(kernel, ns)) };
}

export function inspectResolve(root, ref) {
  const { kernel, kernelRel } = roots(root);
  const parsed = parseQualifiedRef(ref);
  if (!parsed) throw new Error(`ref must be namespace:id.kind, got '${ref}'`);
  const item = resolveItemRef(kernel, ref);
  return { ref, kind: parsed.kind, path: `${kernelRel}/${item.rel}`.replaceAll('\\', '/') };
}

export function inspectDeps(root, ns) {
  const { kernel } = roots(root);
  const enabled = parseRegistry(readFileSync(join(kernel, 'registry.md'), 'utf8'));
  const manifest = loadManifest(kernel, ns);
  const reverse = [];
  for (const candidate of enabled) {
    const m = loadManifest(kernel, candidate);
    if (m.dependsOn.includes(ns)) reverse.push(candidate);
  }
  return { namespace: ns, dependsOn: manifest.dependsOn, usedBy: reverse };
}

export function inspectWorkflow(root, ref) {
  const { kernel, kernelRel } = roots(root);
  const item = resolveItemRef(kernel, ref);
  if (item.kind !== 'workflow' || !existsSync(item.abs)) throw new Error(`workflow '${ref}' not found`);
  const text = readFileSync(item.abs, 'utf8');
  const actions = (text.match(/^actions:\s*\[([^\]]*)\]/m)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const entry = text.match(/^entry:\s*(.+)$/m)?.[1]?.trim() ?? null;
  const next = {};
  for (const action of actions) {
    const a = resolveItemRef(kernel, action);
    const body = readFileSync(a.abs, 'utf8');
    next[action] = body.match(/^next:\s*(.+)$/m)?.[1]?.trim() ?? null;
  }
  return { workflow: ref, path: `${kernelRel}/${item.rel}`.replaceAll('\\', '/'), entry, actions, transitions: next };
}
