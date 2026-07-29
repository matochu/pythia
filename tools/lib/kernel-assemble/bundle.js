/**
 * Delimiter-framed full-text bundle (assemble-reader P8/P10).
 */

import { contentDigest, normalizeContent, sha256Hex, HASH_ALGORITHM, RESOLVER_VERSION, CONTENT_ENCODING, estimateTokens } from './digest.js';

/**
 * Uniform delimiter grammar: kind + source + role + selection + digest (+ kind-specific keys).
 * @param {object} entry
 * @param {'static'|'packet'|'metadata'} kind
 */
export function formatBeginDelimiter(entry, kind) {
  if (kind === 'static') {
    return `<<<BEGIN kind=static source=${entry.path ?? entry.source} role=${entry.role} layer=${entry.layer} selection=${entry.selection ?? 'whole-file'} digest=${entry.digest}>>>`;
  }
  if (kind === 'metadata') {
    return `<<<BEGIN kind=metadata source=${entry.source} role=${entry.role ?? 'metadata'} selection=${entry.selection ?? 'section:Metadata'} digest=${entry.digest}>>>`;
  }
  if (kind === 'headings') {
    return `<<<BEGIN kind=headings source=${entry.source} role=${entry.role ?? 'headings'} selection=headings-index digest=${entry.digest} count=${entry.count}>>>`;
  }
  return `<<<BEGIN kind=packet source=${entry.source} role=${entry.role} selection=${entry.selection} digest=${entry.digest} optimized=${entry.optimized}>>>`;
}

/**
 * @param {string} source
 */
export function formatEndDelimiter(source) {
  return `<<<END source=${source}>>>`;
}

/**
 * Compact TOC after assemble header (Step 8).
 * @param {Array<object>} files
 * @param {Array<object>} packetItems
 */
export function renderToc(files, packetItems) {
  const lines = ['# toc:'];
  let ordinal = 1;
  for (const f of files) {
    const body = normalizeContent(f.content ?? '');
    const bytes = Buffer.byteLength(body, CONTENT_ENCODING);
    const tokens = Math.ceil(bytes / 4);
    lines.push(
      `# ${ordinal} static ${f.path} role=${f.role} layer=${f.layer} selection=${f.selection ?? 'whole-file'} bytes=${bytes} tokens=${tokens} digest=${f.digest}`,
    );
    ordinal += 1;
  }
  for (const item of packetItems) {
    const body = normalizeContent(item.content ?? '');
    const bytes = Buffer.byteLength(body, CONTENT_ENCODING);
    const tokens = Math.ceil(bytes / 4);
    lines.push(
      `# ${ordinal} packet ${item.source} role=${item.role} selection=${item.selection} bytes=${bytes} tokens=${tokens} digest=${item.digest}`,
    );
    ordinal += 1;
  }
  return lines.join('\n');
}

/**
 * @param {Array<object>} files - static files with content
 * @param {Array<object>} packetItems - packet items with content
 * @returns {{ text: string, entries: Array<object> }}
 */
export function renderBundle(files, packetItems) {
  const parts = [];
  const entries = [];

  for (const f of files) {
    const body = normalizeContent(f.content ?? '');
    parts.push(formatBeginDelimiter(f, 'static'));
    parts.push(body);
    parts.push(formatEndDelimiter(f.path));
    entries.push({
      kind: 'static',
      source: f.path,
      role: f.role,
      layer: f.layer,
      selection: f.selection ?? 'whole-file',
      digest: f.digest,
      reason: f.reason ?? `assembly layer ${f.layer} (${f.role})`,
      bytes: Buffer.byteLength(body, CONTENT_ENCODING),
    });
  }

  for (const item of packetItems) {
    const body = normalizeContent(item.content ?? '');
    parts.push(formatBeginDelimiter(item, 'packet'));
    parts.push(body);
    parts.push(formatEndDelimiter(item.source));
    entries.push({
      kind: 'packet',
      source: item.source,
      role: item.role,
      selection: item.selection,
      digest: item.digest,
      reason: item.reason,
      bytes: Buffer.byteLength(body, CONTENT_ENCODING),
    });
  }

  return { text: parts.join('\n'), entries };
}

/**
 * Digest over the exact delimiter-framed bundle text delivered to the agent.
 * @param {string} bundleText
 */
export function computeBundleDigest(bundleText) {
  const payload = [
    `resolverVersion=${RESOLVER_VERSION}`,
    `encoding=${CONTENT_ENCODING}`,
    `hash=${HASH_ALGORITHM}`,
    'kind=bundle',
    normalizeContent(bundleText),
  ].join('\n');
  return `${HASH_ALGORITHM}:${sha256Hex(payload)}`;
}

/**
 * Split size report: static / packet / combined bundle.
 * @param {Array<object>} files
 * @param {Array<object>} packetItems
 * @param {string} bundleText
 */
export function estimateBundleSizes(files, packetItems, bundleText) {
  const staticEst = estimateTokens(files.map((f) => ({ content: f.content })));
  const packetEst = estimateTokens(packetItems.map((p) => ({ content: p.content ?? '' })));
  const bundleEst = estimateTokens([{ content: bundleText }]);
  return {
    method: staticEst.method,
    static: {
      fileCount: files.length,
      utf8Bytes: staticEst.utf8Bytes,
      value: staticEst.value,
    },
    packet: {
      fileCount: packetItems.length,
      utf8Bytes: packetEst.utf8Bytes,
      value: packetEst.value,
    },
    bundle: {
      fileCount: files.length + packetItems.length,
      utf8Bytes: bundleEst.utf8Bytes,
      value: bundleEst.value,
    },
    // Back-compat top-level fields = combined bundle delivered to the agent
    value: bundleEst.value,
    fileCount: files.length + packetItems.length,
    utf8Bytes: bundleEst.utf8Bytes,
  };
}

/**
 * Extract a Markdown section by heading text.
 *
 * Matching: case-insensitive, the heading text must **contain** the query.
 * Exactly one match → ok; zero or multiple → fail closed with candidates.
 *
 * @param {string} text
 * @param {string} sectionTitle
 * @returns {{ ok: true, content: string, heading: string } | { ok: false, code: string, message: string, candidates?: string[] }}
 */
export function extractMarkdownSection(text, sectionTitle) {
  const want = sectionTitle.trim().toLowerCase();
  const lines = text.split('\n');
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    if (m[2].trim().toLowerCase().includes(want)) {
      starts.push({ index: i, level: m[1].length, heading: m[2].trim() });
    }
  }
  if (starts.length === 0) {
    return { ok: false, code: 'read.section_missing', message: `section '${sectionTitle}' not found` };
  }
  if (starts.length > 1) {
    return {
      ok: false,
      code: 'read.section_ambiguous',
      message: `section '${sectionTitle}' matches ${starts.length} headings: ${starts.map((s) => s.heading).join(', ')}`,
      candidates: starts.map((s) => s.heading),
    };
  }
  const { index, level, heading } = starts[0];
  let end = lines.length;
  for (let i = index + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+/);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  return { ok: true, content: lines.slice(index, end).join('\n').replace(/\n$/, ''), heading };
}

/**
 * Extract an artifact's authored `## Metadata` section (exact heading match).
 * Returns compact key/value map + rendered section content, or null when absent.
 *
 * @param {string} text
 * @returns {{ map: Record<string, string>, content: string, digest: string, heading: string } | null}
 */
/**
 * Compact body-free ordered heading index from a markdown snapshot.
 * Each entry: level, exact text, stable anchor, parent anchor (or null).
 *
 * @param {string} text
 * @returns {Array<{ level: number, text: string, anchor: string, parent: string | null }>}
 */
export function extractMarkdownHeadings(text) {
  const lines = text.split('\n');
  const headings = [];
  const stack = [];
  const slugCounts = new Map();

  function makeAnchor(headingText) {
    let base = headingText.trim().toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section';
    const seen = slugCounts.get(base) ?? 0;
    slugCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  }

  for (const line of lines) {
    const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    const level = m[1].length;
    const headingText = m[2].trim();
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1].anchor : null;
    const anchor = makeAnchor(headingText);
    headings.push({ level, text: headingText, anchor, parent });
    stack.push({ level, anchor });
  }
  return headings;
}

/**
 * Stable digest for a headings index (same snapshot as manifest item).
 * @param {Array<object>} headings
 */
export function headingsDigest(headings) {
  return contentDigest(JSON.stringify(headings));
}

export function extractArtifactMetadata(text) {
  const lines = text.split('\n');
  let start = -1;
  let level = 2;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    if (m[2].trim().toLowerCase() === 'metadata') {
      start = i;
      level = m[1].length;
      break;
    }
  }
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+/);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  const content = lines.slice(start, end).join('\n').replace(/\n$/, '');
  const map = {};
  for (const line of lines.slice(start + 1, end)) {
    const m = line.match(/^- ([^:]+):\s*(.*)$/);
    if (m) map[m[1].trim()] = m[2].trim();
  }
  return {
    map,
    content,
    digest: contentDigest(content),
    heading: 'Metadata',
  };
}

export { contentDigest, normalizeContent };
