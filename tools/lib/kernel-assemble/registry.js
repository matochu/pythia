/**
 * Registry + manifest depends-on closure. Executes meta:plugins load semantics.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Plugin manifest ## Metadata allows hyphenated keys (`depends-on`) which the
 * artifact metadata parser rejects by design. Parse locally for manifests only.
 * @param {string} text
 * @returns {Map<string, string>}
 */
export function parseManifestMetadata(text) {
  const fields = new Map();
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === '## Metadata');
  if (start === -1) return fields;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) break;
    const m = lines[i].match(/^\s*-\s+([a-z][a-z0-9_-]*):\s*(.+)\s*$/i);
    if (m) fields.set(m[1].toLowerCase(), m[2].trim());
  }
  return fields;
}

/**
 * @param {string} content
 * @returns {string[]}
 */
export function parseRegistry(content) {
  const enabled = [];
  for (const raw of content.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('## ')) continue;
    if (line.startsWith('- ')) {
      // metadata bullets under ## Metadata — skip field lines
      if (/^-\s+[a-z][a-z0-9_-]*:/i.test(line)) continue;
    }
    const token = (line.startsWith('- ') ? line.slice(2).trim() : line).match(/^(\w+)/);
    if (token) enabled.push(token[1]);
  }
  return enabled;
}

/**
 * @param {string} value
 * @returns {string[]}
 */
export function parseListField(value) {
  if (!value || value === '[]') return [];
  const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  if (!inner) return [];
  return inner.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * @param {string} kernelRoot
 * @param {string} ns
 */
export function loadManifest(kernelRoot, ns) {
  const rel = `${ns}/${ns}.plugin.md`;
  const abs = join(kernelRoot, rel);
  if (!existsSync(abs)) {
    return { missing: true, ns, abs, rel, dependsOn: [], over: null, provides: [] };
  }
  const text = readFileSync(abs, 'utf8');
  const meta = parseManifestMetadata(text);
  const dependsOn = parseListField(meta.get('depends-on') ?? '[]');
  const overRaw = meta.get('over');
  const over = overRaw === 'all' ? 'all' : parseListField(overRaw ?? '[]');
  const provides = parseListField(meta.get('provides') ?? '[]');
  return { missing: false, ns, abs, rel, dependsOn, over, provides, text };
}

/**
 * Transitive depends-on closure starting from `rootNs`, restricted to enabled set.
 * Returns topological order (dependencies before dependents).
 * @param {string} kernelRoot
 * @param {string[]} enabled
 * @param {string} rootNs
 * @returns {{ order: string[], manifests: Map<string, object>, errors: object[] }}
 */
export function dependsOnClosure(kernelRoot, enabled, rootNs) {
  const enabledSet = new Set(enabled);
  const errors = [];
  const manifests = new Map();
  const visiting = new Set();
  const visited = new Set();
  const order = [];

  function visit(ns, dependent) {
    if (visited.has(ns)) return;
    if (visiting.has(ns)) {
      errors.push({
        code: 'depends_on.cycle',
        message: `depends-on cycle involving '${ns}' (dependent '${dependent}')`,
        dependent,
        enabled: [...enabledSet],
      });
      return;
    }
    if (!enabledSet.has(ns)) {
      errors.push({
        code: 'depends_on.not_enabled',
        message: `depends-on '${ns}' from '${dependent}' is not in the enabled set [${[...enabledSet].join(', ')}]`,
        dependent,
        missing: ns,
        enabled: [...enabledSet],
      });
      return;
    }
    visiting.add(ns);
    const manifest = loadManifest(kernelRoot, ns);
    manifests.set(ns, manifest);
    if (manifest.missing) {
      errors.push({
        code: 'manifest.missing',
        message: `registry/enabled plugin '${ns}' has no manifest at ${manifest.rel} (dependent '${dependent}')`,
        dependent,
        missing: ns,
        enabled: [...enabledSet],
      });
    } else {
      for (const dep of manifest.dependsOn) {
        visit(dep, ns);
      }
    }
    visiting.delete(ns);
    visited.add(ns);
    order.push(ns);
  }

  if (!enabledSet.has(rootNs)) {
    errors.push({
      code: 'workflow.plugin_not_enabled',
      message: `workflow plugin '${rootNs}' is not in the enabled set [${[...enabledSet].join(', ')}]`,
      dependent: rootNs,
      enabled: [...enabledSet],
    });
    return { order, manifests, errors };
  }

  visit(rootNs, rootNs);
  return { order, manifests, errors };
}

/**
 * List *.glossary.md and *.rule.md under a plugin namespace folder (flat, sorted).
 * @param {string} kernelRoot
 * @param {string} ns
 */
export function listGlossaryAndRules(kernelRoot, ns) {
  const dir = join(kernelRoot, ns);
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((n) => n.endsWith('.glossary.md') || n.endsWith('.rule.md'));
  names.sort((a, b) => {
    const ka = a.endsWith('.glossary.md') ? 0 : 1;
    const kb = b.endsWith('.glossary.md') ? 0 : 1;
    if (ka !== kb) return ka - kb;
    return a.localeCompare(b);
  });
  return names.map((name) => ({
    rel: `${ns}/${name}`,
    abs: join(dir, name),
    kind: name.endsWith('.glossary.md') ? 'glossary' : 'rule',
  }));
}
