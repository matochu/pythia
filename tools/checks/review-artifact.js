#!/usr/bin/env node
/**
 * Mechanical conformance check for a change:code-review artifact.
 *
 * Usage: node tools/checks/review-artifact.js <file.code-review.md>
 * Exit: 0 = conforming, 1 = violations found, 2 = usage/io error
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

function splitRounds(lines) {
  const idxs = [];
  lines.forEach((l, i) => {
    if (/^## Round CR(\d+|\{N\})/.test(l)) idxs.push(i);
  });
  return idxs.map((start, k) => ({
    start,
    end: k + 1 < idxs.length ? idxs[k + 1] : lines.length,
  }));
}

function section(lines, header) {
  const start = lines.findIndex((l) => l === header);
  if (start === -1) return { lines: [], present: false };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^### /.test(lines[i]) || /^## /.test(lines[i])) { end = i; break; }
  }
  return { lines: lines.slice(start + 1, end), present: true };
}

function parseTable(lines) {
  const rows = [];
  let headerSeen = false;
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    if (/^\|[-\s|:]+\|$/.test(line.trim())) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (!headerSeen) { headerSeen = true; continue; }
    rows.push(cells);
  }
  return rows;
}

function loadRequiredDimensions() {
  const kernel = resolve(dirname(fileURLToPath(import.meta.url)), '../..', '.pythia/kernel');
  const standard = join(kernel, 'change', 'review-dimensions.standard.md');
  if (!existsSync(standard)) {
    die(`${standard}:0: [io.missing_standard] review-dimensions.standard.md not found`, 2);
  }
  const text = readFileSync(standard, 'utf8');
  const dims = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^- `([^`]+)`/);
    if (m) dims.push(m[1]);
  }
  if (dims.length === 0) {
    die(`${standard}:0: [io.empty_standard] no dimension ids found in review-dimensions.standard.md`, 2);
  }
  return new Set(dims);
}

function findingBlocks(sectionLines) {
  const text = sectionLines.join('\n');
  return [...text.matchAll(/\*\*([^*]+)\*\*[\s\S]*?(?=\n\*\*[^*]+\*\*|\s*$)/g)].map((m) => ({
    id: m[1],
    block: m[0],
  }));
}

function resolvePlanPath(reviewFile) {
  const normalized = reviewFile.replace(/\\/g, '/');
  const m = normalized.match(/^(.*)\/develop\/([^/]+)\.code-review\.md$/);
  if (!m) return null;
  return join(m[1], 'plan', `${m[2]}.plan.md`);
}

function countPlanAcceptanceItems(planPath) {
  if (!planPath || !existsSync(planPath)) return null;
  const lines = readFileSync(planPath, 'utf8').split('\n');
  const start = lines.findIndex((l) => l === '## Acceptance');
  if (start === -1) return 0;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  let count = 0;
  for (const line of lines.slice(start + 1, end)) {
    if (/^- \[[ xX]\]/.test(line)) count += 1;
  }
  return count;
}

function parseMetadataField(lines, field) {
  const meta = section(lines, '## Metadata');
  if (!meta.present) return { value: undefined, present: false };
  for (const line of meta.lines) {
    const m = line.match(new RegExp(`^- ${field}:\\s*(.+)$`));
    if (m) return { value: m[1].trim(), present: true };
  }
  return { value: undefined, present: meta.present };
}

function parseRoundChecksDevelop(roundLines) {
  for (const line of roundLines) {
    const m = line.match(/^- checks:\s*\[(D\d+)\]/);
    if (m) return m[1];
  }
  return null;
}

const file = process.argv[2];
if (!file) die('Usage: node tools/checks/review-artifact.js <file.code-review.md>');
if (!existsSync(file)) die(`${file}:0: [io.missing_file] File not found`);

const text = readFileSync(file, 'utf8');
const lines = text.split('\n');
const errors = [];
const isPlaceholder = (value) => value?.includes('{') && value?.includes('}');

const rounds = splitRounds(lines);
if (rounds.length === 0) die(`${file}:0: [io.no_rounds] No '## Round CR{N}' heading found`, 2);
const latest = rounds[rounds.length - 1];
const roundLines = lines.slice(latest.start, latest.end);

const outOfScope = section(roundLines, '### Out of change scope');
if (!outOfScope.present) {
  errors.push(`${file}:0: [outofscope.missing] Missing required section '### Out of change scope'`);
}

const requiredDimensions = loadRequiredDimensions();
const dimRows = parseTable(section(roundLines, '### Dimensions').lines);
const seenDimensions = new Set(dimRows.map((r) => r[0]));
for (const dim of requiredDimensions) {
  if (!seenDimensions.has(dim)) {
    errors.push(`${file}:0: [dimensions.unevaluated] Missing required dimension row '${dim}'`);
  }
}

const acceptanceRows = parseTable(section(roundLines, '### Acceptance Coverage').lines);
const planPath = resolvePlanPath(resolve(file));
const acceptanceCount = countPlanAcceptanceItems(planPath);
if (acceptanceCount === null) {
  if (acceptanceRows.length === 0) {
    errors.push(`${file}:0: [acceptance.uncovered] No plan sibling found — ### Acceptance Coverage must have at least one row (e.g. n/a — no plan)`);
  }
} else if (acceptanceRows.length < acceptanceCount) {
  errors.push(`${file}:0: [acceptance.uncovered] ### Acceptance Coverage has ${acceptanceRows.length} row(s) but plan has ${acceptanceCount} acceptance item(s)`);
}

const findingsLines = section(roundLines, '### Findings').lines;
const findings = findingBlocks(findingsLines);
const seenIds = new Set();
for (const { id, block } of findings) {
  if (isPlaceholder(id)) continue;
  if (!/^F\d+$/.test(id)) {
    errors.push(`${file}:0: [findings.id_shape] Finding id '${id}' does not match F{N}`);
  }
  if (seenIds.has(id)) {
    errors.push(`${file}:0: [findings.id_shape] Duplicate finding id '${id}'`);
  }
  seenIds.add(id);

  const severity = (block.match(/^- severity:\s*(.+)$/m) ?? [])[1]?.trim();
  const type = (block.match(/^- type:\s*(.+)$/m) ?? [])[1]?.trim();
  const confidence = (block.match(/^- confidence:\s*(.+)$/m) ?? [])[1]?.trim();
  const where = (block.match(/^- where:\s*(.+)$/m) ?? [])[1]?.trim();
  const claim = (block.match(/^- claim:\s*(.+)$/m) ?? [])[1]?.trim();
  const evidence = (block.match(/^- evidence:\s*(.+)$/m) ?? [])[1]?.trim();
  const impact = (block.match(/^- impact:\s*(.+)$/m) ?? [])[1]?.trim();

  if (!severity || !type || !confidence || !where || !claim || !evidence || !impact) {
    errors.push(`${file}:0: [findings.shape] ${id} is missing one of severity/type/confidence/where/claim/evidence/impact`);
  }

  if (severity && !isPlaceholder(severity) && !['error', 'warn', 'info'].includes(severity)) {
    errors.push(`${file}:0: [findings.vocabulary] ${id} severity '${severity}' is invalid`);
  }

  if (type && !isPlaceholder(type) && ![
    'correctness', 'security', 'design', 'architecture', 'patterns', 'simplification',
    'test-coverage', 'gap', 'missing-validation', 'ambiguity',
  ].includes(type)) {
    errors.push(`${file}:0: [findings.vocabulary] ${id} type '${type}' is invalid`);
  }

  if (confidence && !isPlaceholder(confidence)) {
    const m = confidence.match(/^(\d{1,2})\/10$/);
    const value = m ? Number(m[1]) : NaN;
    if (!Number.isFinite(value) || value < 1 || value > 10) {
      errors.push(`${file}:0: [findings.confidence] ${id} confidence '${confidence}' is invalid`);
    }
  }
}

const lowConfLines = section(roundLines, '### Low-confidence observations').lines;
for (const { id, block } of findingBlocks(lowConfLines)) {
  if (isPlaceholder(id)) continue;
  const severity = (block.match(/^- severity:\s*(.+)$/m) ?? [])[1]?.trim();
  if (severity === 'error') {
    errors.push(`${file}:0: [findings.confidence_tail_error] ${id} is severity error under ### Low-confidence observations — error findings must stay in ### Findings`);
  }
}

const roundDevelop = parseRoundChecksDevelop(roundLines);
const { value: developMeta, present: metadataPresent } = parseMetadataField(lines, 'develop');
if (roundDevelop) {
  if (!metadataPresent || developMeta === undefined) {
    errors.push(`${file}:0: [metadata.develop_missing] Latest round links develop ${roundDevelop} but ## Metadata has no develop field`);
  } else if (!isPlaceholder(developMeta) && developMeta !== roundDevelop) {
    errors.push(`${file}:0: [metadata.develop_mismatch] Metadata develop '${developMeta}' does not match latest round checks '${roundDevelop}'`);
  }
} else if (developMeta !== undefined && !isPlaceholder(developMeta) && developMeta !== '-' && developMeta !== '—') {
  errors.push(`${file}:0: [metadata.develop_standalone] Standalone round (no - checks:) requires develop '-' or '—', got '${developMeta}'`);
}

for (const err of errors) console.error(err);
process.exit(errors.length === 0 ? 0 : 1);
