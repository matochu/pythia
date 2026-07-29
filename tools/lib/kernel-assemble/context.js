/**
 * Markdown helpers for workflow Context rows and fence extraction.
 */

/**
 * @param {string} text - workflow markdown
 * @param {string} actionRef - qualified action ref e.g. core:develop.action
 * @returns {string[]} context item refs
 */
export function contextRefsForAction(text, actionRef) {
  const start = text.split('\n').findIndex((l) => l === '## Context');
  if (start === -1) return [];
  const lines = text.split('\n');
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      end = i;
      break;
    }
  }
  const refs = [];
  for (const line of lines.slice(start + 1, end)) {
    if (!line.trim().startsWith('|')) continue;
    if (/^\|[-\s|:]+\|$/.test(line.trim())) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    if (cells[0] === 'action' || cells[0] === '------') continue;
    if (cells[0] !== actionRef) continue;
    for (const part of cells[1].split(',')) {
      const ref = part.trim();
      if (ref) refs.push(ref);
    }
  }
  return refs;
}

/** Return the qualified action refs declared by a workflow card. */
export function workflowActions(text) {
  const m = text.match(/^actions:\s*\[([^\]]*)\]/m);
  if (!m) return [];
  return m[1].split(',').map((s) => s.trim()).filter(Boolean);
}
