#!/usr/bin/env node
/**
 * Mechanical conformance check for a core:develop artifact (KERNEL/core/develop.action.md Steps 1-9).
 *
 * Inputs: the develop artifact itself, plus any sibling artifact it typed-links from a
 * `### Review Response` row's `- addresses:` link (resolved from the link, never a hardcoded
 * filename). Nothing else is read.
 *
 * Usage: node tools/checks/develop-artifact.js <file.develop.md>
 * Exit: 0 = conforming, 1 = violations found, 2 = usage/io error
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from '../lib/repo-root.js';
import {
  loadRoundHeadingContract,
  parseDevelopCheckerVocabulary,
} from '../lib/artifact-vocabulary.js';

function usage() {
  console.error('Usage: node tools/checks/develop-artifact.js <file.develop.md>');
}

function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

const KERNEL = join(projectRoot(dirname(fileURLToPath(import.meta.url))), '.pythia/kernel');

function loadDevelopContracts() {
  const templatePath = join(KERNEL, 'core', 'develop.template.md');
  const actionPath = join(KERNEL, 'core', 'develop.action.md');
  if (!existsSync(templatePath)) die(`${templatePath}:0: [io.missing_template] develop.template.md not found`, 2);
  if (!existsSync(actionPath)) die(`${actionPath}:0: [io.missing_action] develop.action.md not found`, 2);
  const round = loadRoundHeadingContract(readFileSync(templatePath, 'utf8'));
  if (!round.ok) die(`${templatePath}:0: [${round.code}] ${round.message}`, 2);
  const vocab = parseDevelopCheckerVocabulary(readFileSync(actionPath, 'utf8'));
  if (!vocab.ok) die(`${actionPath}:0: [${vocab.code}] ${vocab.message}`, 2);
  return { roundHeadingRe: round.re, roundPrefix: round.prefix, vocabulary: vocab.vocabulary };
}

// ── helpers ──────────────────────────────────────────────────────────────────

function splitRounds(lines, roundHeadingRe) {
  const idxs = [];
  lines.forEach((l, i) => {
    if (roundHeadingRe.test(l)) idxs.push(i);
  });
  return idxs.map((start, k) => ({
    start,
    end: k + 1 < idxs.length ? idxs[k + 1] : lines.length,
  }));
}

function sectionLines(roundLines, header) {
  const start = roundLines.findIndex((l) => l === header);
  if (start === -1) return [];
  let end = roundLines.length;
  for (let i = start + 1; i < roundLines.length; i++) {
    if (/^### /.test(roundLines[i]) || /^## /.test(roundLines[i])) { end = i; break; }
  }
  return roundLines.slice(start + 1, end);
}

function parseTable(sectionLines_) {
  const rows = [];
  let headerSeen = false;
  for (const line of sectionLines_) {
    if (!line.trim().startsWith('|')) continue;
    if (/^\|[-\s|:]+\|$/.test(line.trim())) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (!headerSeen) { headerSeen = true; continue; } // skip header row
    rows.push(cells);
  }
  return rows;
}

function parseTaskIds(lines) {
  const ids = [];
  const tasksStart = lines.findIndex((l) => l === '## Tasks');
  if (tasksStart === -1) return ids;
  let end = lines.length;
  for (let i = tasksStart + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  for (const line of lines.slice(tasksStart + 1, end)) {
    const m = line.match(/^- \[[ xX]\]\s*(T\d+)/);
    if (m) ids.push(m[1]);
  }
  return ids;
}

function linkedFindingSeverity(currentFile, address) {
  const [pathPart, anchorPart] = address.split('#');
  if (!pathPart || !anchorPart) return null;
  const target = resolve(join(dirname(currentFile), pathPart));
  if (!existsSync(target)) return null;
  const text = readFileSync(target, 'utf8');
  const anchor = anchorPart.split('@')[0].replace(/^f/i, 'F').replace(/^p/i, 'P');
  const id = anchor.toUpperCase();
  const byF = new RegExp(`\\*\\*${id}\\*\\*[\\s\\S]*?^- severity:\\s*(\\S+)`, 'm');
  const match = text.match(byF);
  return match ? match[1] : null;
}

// ── checks ───────────────────────────────────────────────────────────────────

function checkTasksUnenumerated(file, taskIds, taskResultRows) {
  const errors = [];
  const covered = new Set(taskResultRows.map((r) => r[0]));
  for (const id of taskIds) {
    if (!covered.has(id))
      errors.push(`${file}:0: [tasks.unenumerated] Task ${id} is in ## Tasks but has no row in the latest round's ### Task Results`);
  }
  return errors;
}

function checkHandoffUnaccounted(file, taskResultRows, handoffText, vocabulary) {
  const errors = [];
  const outcomeList = [...vocabulary.taskOutcomes].join('|');
  for (const [id, outcome] of taskResultRows) {
    if (!vocabulary.taskOutcomes.has(outcome)) {
      errors.push(`${file}:0: [task_results.outcome_vocabulary] ${id} has outcome '${outcome}', not one of ${outcomeList}`);
      continue;
    }
    if (outcome === 'done') continue;
    const re = new RegExp(`\\b${id}\\b[\\s\\S]{0,200}?(blocked:|deferred:)`);
    if (!re.test(handoffText))
      errors.push(`${file}:0: [handoff.unaccounted] ${id} outcome '${outcome}' has no blocked:/deferred: reason in ### Handoff`);
  }
  return errors;
}

function checkDeviationsVocabulary(file, deviationRows, vocabulary) {
  const errors = [];
  const sevList = [...vocabulary.severity].join('|');
  const typeList = [...vocabulary.type].join('|');
  const statusList = [...vocabulary.status].join('|');
  for (const row of deviationRows) {
    const [id, severity, type, , , status] = row;
    if (!vocabulary.severity.has(severity))
      errors.push(`${file}:0: [deviations.vocabulary] ${id ?? '(row)'} Severity '${severity}' not one of ${sevList}`);
    if (!vocabulary.type.has(type))
      errors.push(`${file}:0: [deviations.vocabulary] ${id ?? '(row)'} Type '${type}' not one of ${typeList}`);
    if (!vocabulary.status.has(status))
      errors.push(`${file}:0: [deviations.vocabulary] ${id ?? '(row)'} Status '${status}' not one of ${statusList}`);
  }
  return errors;
}

function checkDeviationsDropped(file, allRounds, latestDeviationRows) {
  const errors = [];
  const openHistory = new Map();
  for (let i = 0; i < allRounds.length - 1; i++) {
    const roundLines = allRounds[i].lines;
    for (const row of parseTable(sectionLines(roundLines, '### Deviations'))) {
      const [id, , , , , status] = row;
      if (id && status === 'open') openHistory.set(id, i + 1);
    }
  }
  const latestIds = new Set(latestDeviationRows.map((r) => r[0]).filter(Boolean));
  for (const [id] of openHistory) {
    if (!latestIds.has(id)) {
      errors.push(`${file}:0: [deviations.dropped] Deviation '${id}' was open in an earlier round but is absent from the latest ### Deviations table`);
    }
  }
  return errors;
}

function checkEvidenceResultVocabulary(file, evidenceRows, vocabulary) {
  const errors = [];
  const resultList = [...vocabulary.evidenceResults].join('|');
  for (const row of evidenceRows) {
    const [id, , result] = row;
    if (!vocabulary.evidenceResults.has(result))
      errors.push(`${file}:0: [evidence.result_vocabulary] ${id ?? '(row)'} Result '${result}' is not one of ${resultList}`);
  }
  return errors;
}

function checkOutOfPlanShape(file, lines) {
  const errors = [];
  const start = lines.findIndex((l) => l === '## Out of plan');
  if (start === -1) return errors;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  const rows = parseTable(lines.slice(start + 1, end));
  for (const row of rows) {
    if (row.length < 4 || row.some((c) => c === ''))
      errors.push(`${file}:0: [outofplan.shape] ## Out of plan row has an empty column: ${row.join(' | ')}`);
  }
  return errors;
}

function checkDecisionLogEntryFormat(file, lines) {
  const errors = [];
  const start = lines.findIndex((l) => l === '## Decision Log');
  if (start === -1) return errors;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  const re = /^- (\w+)\(([^)]*)\): (.*)$/;
  for (const line of lines.slice(start + 1, end)) {
    if (!line.trim().startsWith('-')) continue;
    const m = line.match(re);
    if (!m)
      errors.push(`${file}:0: [decision_log.entry_format] Entry does not match '- author(round): text': ${line}`);
    else if (m[1] !== 'user' && m[1] !== 'agent')
      errors.push(`${file}:0: [decision_log.entry_format] author '${m[1]}' is not user|agent: ${line}`);
  }
  return errors;
}

function checkReviewResponseCoverage(file, roundLines, vocabulary) {
  const errors = [];
  const start = roundLines.findIndex((l) => l === '### Review Response');
  if (start === -1) return { errors, addresses: [] };
  let end = roundLines.length;
  for (let i = start + 1; i < roundLines.length; i++) {
    if (/^### /.test(roundLines[i]) || /^## /.test(roundLines[i])) { end = i; break; }
  }
  const section = roundLines.slice(start + 1, end);
  const rows = parseTable(section);
  const addresses = [];
  const dispositionList = vocabulary.dispositionPrefixes.join('|');
  for (const row of rows) {
    const [finding, disposition] = row;
    const linkMatch = finding && finding.match(/\]\(([^)]+)\)/);
    const address = linkMatch?.[1];
    if (address) addresses.push(address);
    const prefixOk = vocabulary.dispositionPrefixes.some((p) => (disposition ?? '').startsWith(p));
    if (!prefixOk)
      errors.push(`${file}:0: [review_response.coverage] Disposition '${disposition}' not one of ${dispositionList}`);
    const severity = address ? linkedFindingSeverity(file, address) : null;
    if ((disposition ?? '').startsWith('acknowledged') && severity === 'error')
      errors.push(`${file}:0: [review_response.coverage] error-severity finding disposed as 'acknowledged' (not allowed — Step 8 severity gate)`);
  }
  return { errors, addresses };
}

function resolveReviewResponseSiblings(file, addresses) {
  const errors = [];
  for (const addr of addresses) {
    const path = addr.split('#')[0];
    if (!path) continue;
    const resolved = resolve(join(dirname(file), path));
    if (!existsSync(resolved))
      errors.push(`${file}:0: [review_response.unresolvable] Linked sibling not found: ${path}`);
  }
  return errors;
}

// ── main ─────────────────────────────────────────────────────────────────────

const [file] = process.argv.slice(2);
if (!file) { usage(); process.exit(2); }
if (!existsSync(file)) die(`${file}:0: [io.missing_file] File not found`, 2);

const { roundHeadingRe, roundPrefix, vocabulary } = loadDevelopContracts();
const content = readFileSync(file, 'utf8');
const lines = content.split('\n');

const taskIds = parseTaskIds(lines);
const rounds = splitRounds(lines, roundHeadingRe);
if (rounds.length === 0) die(`${file}:0: [io.no_rounds] No '## Round ${roundPrefix}{N}' heading found`, 2);
const latest = rounds[rounds.length - 1];
const roundLines = lines.slice(latest.start, latest.end);
const roundsWithLines = rounds.map((r) => ({ ...r, lines: lines.slice(r.start, r.end) }));

const taskResultRows = parseTable(sectionLines(roundLines, '### Task Results'));
const handoffText = sectionLines(roundLines, '### Handoff').join('\n');
const deviationRows = parseTable(sectionLines(roundLines, '### Deviations'));
const evidenceRows = parseTable(sectionLines(roundLines, '### Evidence'));

let errors = [
  ...checkTasksUnenumerated(file, taskIds, taskResultRows),
  ...checkHandoffUnaccounted(file, taskResultRows, handoffText, vocabulary),
  ...checkDeviationsVocabulary(file, deviationRows, vocabulary),
  ...checkDeviationsDropped(file, roundsWithLines, deviationRows),
  ...checkEvidenceResultVocabulary(file, evidenceRows, vocabulary),
  ...checkOutOfPlanShape(file, lines),
  ...checkDecisionLogEntryFormat(file, lines),
];

const { errors: reviewErrors, addresses } = checkReviewResponseCoverage(file, roundLines, vocabulary);
errors = errors.concat(reviewErrors, resolveReviewResponseSiblings(file, addresses));

for (const e of errors) console.error(e);
if (errors.length > 0) {
  console.error(`${file}:0: [develop_artifact.summary] Validation failed with ${errors.length} error(s).`);
  process.exit(1);
}
process.exit(0);
