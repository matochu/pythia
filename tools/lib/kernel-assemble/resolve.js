/**
 * Item-ref resolution per meta:references §Item Path Map / §Sibling Template.
 * Source of order/identity: meta:links §Assembly + meta:references — this module executes, never redefines.
 */

import { join } from 'node:path';

export const ITEM_PATH_MAP = Object.freeze({
  action: (ns, id) => `${ns}/${id}.action.md`,
  template: (ns, id) => `${ns}/${id}.template.md`,
  workflow: (ns, id) => `${ns}/${id}.workflow.md`,
  block: (ns, id) => `${ns}/${id}.block.md`,
  glossary: (ns, id) => `${ns}/${id}.glossary.md`,
  rule: (ns, id) => `${ns}/${id}.rule.md`,
  standard: (ns, id) => `${ns}/${id}.standard.md`,
  plugin: (ns, id) => `${ns}/${id}.plugin.md`,
  scenario: (ns, id) => `${ns}/scenarios/${id}.scenario.md`,
});

const QUALIFIED_RE = /^([a-z][a-z0-9_-]*):([a-z][a-z0-9_-]*)\.([a-z][a-z0-9_-]*)$/i;

/**
 * @param {string} ref
 * @returns {{ namespace: string, id: string, kind: string } | null}
 */
export function parseQualifiedRef(ref) {
  if (typeof ref !== 'string') return null;
  const m = ref.trim().match(QUALIFIED_RE);
  if (!m) return null;
  return { namespace: m[1], id: m[2], kind: m[3] };
}

/**
 * @param {string} kernelRoot
 * @param {string} ref - namespace:id.kind
 * @returns {{ abs: string, rel: string, namespace: string, id: string, kind: string }}
 */
export function resolveItemRef(kernelRoot, ref) {
  const parsed = parseQualifiedRef(ref);
  if (!parsed) {
    throw Object.assign(new Error(`unresolvable item ref '${ref}' — expected namespace:id.kind`), {
      code: 'ref.unqualified',
      dependent: ref,
    });
  }
  const mapper = ITEM_PATH_MAP[parsed.kind];
  if (!mapper) {
    throw Object.assign(new Error(`unknown kind '${parsed.kind}' in '${ref}'`), {
      code: 'ref.unknown_kind',
      dependent: ref,
    });
  }
  const rel = mapper(parsed.namespace, parsed.id);
  return { abs: join(kernelRoot, rel), rel, ...parsed };
}

/** Sibling template for an action abs path. */
export function siblingTemplatePath(actionAbs) {
  return actionAbs.replace(/\.action\.md$/, '.template.md');
}
