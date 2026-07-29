/**
 * Expand action `reads` patterns into a work packet (assemble-reader Steps 5–6).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { contentDigest } from './digest.js';

/**
 * @param {string} fenceBody - lines inside ```action ... ```
 * @returns {string[]}
 */
export function parseReadsFromActionFence(fenceBody) {
  const m = fenceBody.match(/^reads:\s*\[([^\]]*)\]/m);
  if (!m) return [];
  const inner = m[1].trim();
  if (!inner) return [];
  return inner.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Extract the first ```action ... ``` fence body from an action card.
 * @param {string} text
 */
export function extractActionFence(text) {
  const m = text.match(/```action\n([\s\S]*?)```/);
  return m ? m[1] : '';
}

/**
 * @param {string} scopesRoot
 * @param {string} scopeId
 * @param {string} track
 * @param {string[]} patterns
 * @returns {{ items: object[], diagnostics: object[], errors: object[] }}
 */
export function expandWorkPacket(scopesRoot, scopeId, track, patterns) {
  const items = [];
  const diagnostics = [];
  const errors = [];
  const scopeRoot = resolve(scopesRoot, scopeId);

  for (const raw of patterns) {
    const optional = raw.endsWith('?');
    const pattern = optional ? raw.slice(0, -1) : raw;
    const expanded = pattern.replaceAll('{track}', track);

    if (expanded.includes('..') || expanded.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(expanded)) {
      errors.push({
        code: 'packet.path_escape',
        message: `reads pattern '${raw}' is malformed or escapes SCOPES`,
        pattern: raw,
      });
      continue;
    }

    const candidates = expandGlob(scopeRoot, expanded);
    if (candidates.error) {
      errors.push({
        code: candidates.error,
        message: candidates.message,
        pattern: raw,
      });
      continue;
    }

    if (candidates.paths.length === 0) {
      const diag = {
        code: optional ? 'packet.missing_optional' : 'packet.missing_required',
        message: `reads pattern '${raw}' matched no files under ${scopeId}/`,
        pattern: raw,
        optional,
      };
      diagnostics.push(diag);
      if (!optional) {
        errors.push(diag);
      }
      continue;
    }

    for (const abs of candidates.paths) {
      const resolvedAbs = resolve(abs);
      const relFromScopes = relative(resolve(scopesRoot), resolvedAbs).split(sep).join('/');
      // Escape if relative path leaves SCOPES, or absolute path is outside SCOPES.
      if (relFromScopes.startsWith('..') || !isInside(scopesRoot, resolvedAbs)) {
        errors.push({
          code: 'packet.path_escape',
          message: `resolved path escapes SCOPES: ${abs}`,
          pattern: raw,
        });
        continue;
      }
      const content = readFileSync(resolvedAbs, 'utf8');
      const source = relative(scopeRoot, resolvedAbs).split(sep).join('/');
        items.push({
        source,
        abs: resolvedAbs,
        pattern: raw,
        optional,
        anchor: 'file',
        role: 'read',
        reason: `action reads pattern ${raw}`,
        digest: contentDigest(content),
        content,
        selection: 'whole-file',
        optimized: false,
      });
    }
  }

  // Stable order by source path
  items.sort((a, b) => a.source.localeCompare(b.source));
  return { items, diagnostics, errors };
}


function isInside(root, target) {
  const r = resolve(root);
  const t = resolve(target);
  return t === r || t.startsWith(r + sep);
}

/**
 * Expand a relative pattern that may contain a single * in one path segment.
 * @param {string} scopeRoot
 * @param {string} pattern
 */
function expandGlob(scopeRoot, pattern) {
  const parts = pattern.split('/');
  if (parts.some((p) => p === '..')) {
    return { error: 'packet.path_escape', message: `pattern contains '..': ${pattern}`, paths: [] };
  }

  /** @type {string[]} */
  let currents = [scopeRoot];
  for (const part of parts) {
    const next = [];
    if (part.includes('*')) {
      if (part.includes('**')) {
        return { error: 'packet.malformed_pattern', message: `recursive globs not supported: ${pattern}`, paths: [] };
      }
      const re = globToRegExp(part);
      for (const cur of currents) {
        if (!existsSync(cur) || !statSync(cur).isDirectory()) continue;
        for (const name of readdirSync(cur)) {
          if (re.test(name)) next.push(join(cur, name));
        }
      }
    } else {
      for (const cur of currents) {
        next.push(join(cur, part));
      }
    }
    currents = next;
  }

  const paths = currents.filter((p) => existsSync(p) && statSync(p).isFile());
  return { paths };
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`);
}
