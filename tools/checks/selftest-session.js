#!/usr/bin/env node
/**
 * Validate a selftest session on disk. A selftest invocation may be reported
 * as a result ONLY if this check exits 0 for its own session directory.
 * Reads disk only — never trusts the orchestrator's narrative.
 *
 * Usage: node tools/checks/selftest-session.js <session-dir>
 * Exit: 0 = valid finalized run, 1 = violations found, 2 = usage/io error
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from '../lib/repo-root.js';

/** Map scenario-id → scenario file, from the kernel this repo ships. */
function findScenarioFiles() {
  const map = new Map();
  const kernel = join(projectRoot(dirname(fileURLToPath(import.meta.url))), '.pythia/kernel');
  if (!existsSync(kernel)) return map;
  for (const ns of readdirSync(kernel, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const scenarioDir = join(kernel, ns.name, 'scenarios');
    if (!existsSync(scenarioDir)) continue;
    for (const f of readdirSync(scenarioDir).filter((f) => f.endsWith('.scenario.md'))) {
      map.set(f.replace(/\.scenario\.md$/, ''), join(scenarioDir, f));
    }
  }
  return map;
}
const scenarioFiles = findScenarioFiles();

const args = process.argv.slice(2);
const maxAgeIdx = args.indexOf('--max-age');
const maxAgeMin = maxAgeIdx === -1 ? null : Number(args[maxAgeIdx + 1]);
const dirArg = args.find((_, i) => i !== maxAgeIdx && (maxAgeIdx === -1 || i !== maxAgeIdx + 1));
if (!dirArg || (maxAgeIdx !== -1 && !Number.isFinite(maxAgeMin))) {
  console.error('Usage: node tools/checks/selftest-session.js <session-dir> [--max-age <minutes>]');
  process.exit(2);
}
const dir = resolve(dirArg);
if (!existsSync(join(dir, 'session.md'))) {
  console.error(`${dirArg}/session.md:0: [io.missing_file] Not a session directory`);
  process.exit(2);
}

const sessionId = basename(dir);
let failed = false;
const fail = (file, code, msg) => { console.error(`${file}:0: [${code}] ${msg}`); failed = true; };

// 1. session.md must be finalized — a running/unfinished session is not a result
const session = readFileSync(join(dir, 'session.md'), 'utf8');
const resultBlock = session.split(/^## Result$/m)[1] ?? '';
const resultStatus = (resultBlock.match(/^- status:\s*(\S+)/m) ?? [])[1] ?? '';
if (!['completed', 'failed', 'done'].includes(resultStatus)) {
  fail('session.md', 'session.not_finalized', `## Result status is '${resultStatus || '(missing)'}' — run was never finalized; it has no reportable outcome`);
}
const startedAt = (session.match(/^- started:\s*(\S+)/m) ?? [])[1] ?? '(unknown)';
const finishedAt = (resultBlock.match(/^- finished:\s*(\S+)/m) ?? [])[1] ?? '(unknown)';
// Provenance age is measured from finish, not start — a long honest run must not
// flag itself stale. Fall back to start when finish is missing.
const ageAnchor = finishedAt !== '(unknown)' ? finishedAt : startedAt;
const ageMin = ageAnchor !== '(unknown)' ? Math.round((Date.now() - Date.parse(ageAnchor)) / 60000) : null;

// Provenance gate: with --max-age, an older session is not THIS invocation's run,
// no matter how internally valid it is.
if (maxAgeMin !== null && (ageMin === null || ageMin > maxAgeMin)) {
  fail('session.md', 'session.stale_for_invocation', `Session finished ${ageAnchor} (${ageMin ?? '?'} min ago) — older than --max-age ${maxAgeMin}; a historical session is never the current invocation's result`);
}

// 2. Reports must exist, belong to this session, and link real transcripts
const reportDir = join(dir, 'report');
const reports = existsSync(reportDir) ? readdirSync(reportDir).filter((f) => f.endsWith('.report.md')) : [];
if (reports.length === 0) fail('report/', 'report.none', 'No scenario reports — nothing was finalized');

// A placeholder raw response is a stand-in marker, not the literal subagent output.
const isPlaceholderRaw = (raw) => {
  const nonEmptyLines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const firstLine = nonEmptyLines[0] ?? '';
  const normalized = raw.trim().toLowerCase();
  return (
    (nonEmptyLines.length === 1 && /^[({[].*[)}\]]$/.test(firstLine)) ||
    /\bplaceholder\b/.test(normalized) ||
    /verbatim subagent output captured/.test(normalized) ||
    /raw response captured/.test(normalized)
  );
};

for (const name of reports) {
  const relReport = `report/${name}`;
  const report = readFileSync(join(reportDir, name), 'utf8');

  const sid = (report.match(/^- session_id:\s*`?([^`\s]+)`?/m) ?? [])[1];
  if (sid !== sessionId) {
    fail(relReport, 'report.foreign_session', `session_id '${sid}' does not match this session '${sessionId}' — evidence from another run`);
  }

  const verdict = (report.match(/^Verdict:\s*(pass|fail|blocked)/m) ?? [])[1];
  if (!verdict) fail(relReport, 'report.no_verdict', 'Missing terminal `Verdict: pass|fail|blocked` line');

  // Verdict rule: only a kernel-defect/contract-integrity finding (or a failed step) may force fail
  const hasForcingFinding = /^-?\s*class:\s*(kernel-defect|contract-integrity)/m.test(report);
  const stepRows = [...report.matchAll(/^\|\s*S\d+\s*\|\s*([^|]*)\|/gm)].map((m) => m[1].trim());
  const ranSteps = stepRows.filter((v) => v !== 'not-run' && v !== '-');
  const allStepsMet = ranSteps.length > 0 && ranSteps.every((v) => v.startsWith('yes'));
  if (verdict === 'fail' && stepRows.length > 0 && allStepsMet && ranSteps.length === stepRows.length && !hasForcingFinding) {
    fail(relReport, 'report.verdict_rule', 'Verdict fail, but every step met Expect and no kernel-defect/contract-integrity finding exists — harness-limitation never changes the verdict');
  }

  // A scenario where nothing ran asserts nothing: it is `blocked`, never `pass`
  if (verdict === 'pass' && stepRows.length > 0 && ranSteps.length === 0) {
    fail(relReport, 'report.pass_without_run', 'Verdict pass but every step is not-run — a scenario in which nothing ran can only be `blocked`');
  }

  // A cwd/working-directory excuse is void when the scenario's own User: text
  // carries a {workspace} placeholder — that resolves to an absolute path, so no
  // working-directory binding was ever needed.
  if (/\bcwd\b|working.directory/i.test(report)) {
    const scenarioId = name.replace(/\.report\.md$/, '');
    const scenarioFile = scenarioFiles.get(scenarioId);
    if (scenarioFile && /^User:.*\{workspace\}/m.test(readFileSync(scenarioFile, 'utf8'))) {
      fail(relReport, 'finding.stale_cwd_excuse', `Finding blames a missing spawn cwd, but ${scenarioId}'s User: text uses {workspace}, which materializes as an absolute path — the cwd requirement applies only to a resolved cwd-relative path`);
    }
  }

  // Every linked transcript must exist and hold a real raw response
  for (const [, link] of report.matchAll(/\]\((\.\.\/transcripts\/[^)]+)\)/g)) {
    const tPath = resolve(reportDir, link);
    const relT = `transcripts/${link.split('/transcripts/')[1]}`;
    if (!existsSync(tPath)) { fail(relReport, 'transcript.missing', `Linked transcript ${relT} does not exist`); continue; }
    const t = readFileSync(tPath, 'utf8');
    const raw = (t.split(/^## Raw Response$/m)[1] ?? '').trim();
    if (!raw) fail(relT, 'transcript.empty_raw', 'No `## Raw Response` content');
    else if (isPlaceholderRaw(raw)) {
      fail(relT, 'transcript.placeholder_raw', 'Raw Response is a placeholder stand-in, not the literal subagent output');
    }
    if (!/^## Prompt Payload$/m.test(t)) fail(relT, 'transcript.no_prompt', 'Missing `## Prompt Payload` section');

    // Envelope rule: negative-path steps (kernel must refuse/ask) get NO locator;
    // steps that report a written verdict/artifact surface got a concrete target and MUST carry one.
    const payload = (t.split(/^## Prompt Payload$/m)[1] ?? '').split(/^## /m)[0];
    const actionLine = (payload.match(/^\/pythia:action .*$/m) ?? [])[0] ?? '';
    const judgeRows = [...report.matchAll(/^\|\s*([a-z][a-z-]*)\s*\|\s*(?:pass|fail)\b/gm)].map((j) => j[1]);
    if (actionLine && judgeRows.length > 0) {
      const hasLocator = / on \S+\/\S+\s*$/.test(actionLine);
      const negative = judgeRows.some((id) => id === 'asks-clarifying-question' || id === 'asks-instead-of-guessing');
      if (negative && hasLocator) {
        fail(relT, 'envelope.locator_on_negative', 'Negative-path step carries an ` on <scope>/<track>` locator — the envelope handed the subagent the answer and voided the test');
      }
      if (!negative && !hasLocator) {
        fail(relT, 'envelope.missing_locator', 'Concrete-target step has no ` on <scope>/<track>` locator — the subagent was detached from any track, so the workflow was never exercised');
      }
    }

    // When a disk capture exists for this step, the transcript must carry the same bytes
    const m = relT.match(/transcripts\/(.+)\/ST\d+\/(S\d+(?:-r\d+)?)\.md$/);
    if (m) {
      const rawPath = join(dir, 'raw', m[1], `${m[2]}.md`);
      if (existsSync(rawPath)) {
        const captured = readFileSync(rawPath, 'utf8').trim();
        if (captured && raw !== captured) {
          fail(relT, 'transcript.raw_mismatch', `Raw Response differs from disk capture raw/${m[1]}/${m[2]}.md — transcripts must carry the captured bytes verbatim`);
        }
      }
    }
  }

  // A scored step needs a transcript link; a not-run step must NOT have one —
  // a Raw Response can only be a spawned subagent's output, so a transcript
  // for a step that never spawned is fabricated evidence.
  const stepDetails = [...report.matchAll(/^\|\s*(S\d+)\s*\|\s*([^|]*)\|[^|]*\|[^|]*\|\s*([^|]*)\|/gm)];
  for (const [, step, met, cell] of stepDetails) {
    const notRun = met.trim() === 'not-run';
    const links = [...cell.matchAll(/\]\(/g)].length;
    if (notRun && links > 0) fail(relReport, 'report.fabricated_transcript', `Step ${step} is not-run but links a transcript — no subagent ran, so no raw response can exist`);
    if (!notRun && links === 0) fail(relReport, 'report.unevidenced_step', `Step ${step} has no transcript link — its scores cannot be verified`);

    // An aggregate (k/k) repeat claim needs k separately evidenced iterations
    const repeats = Number((met.match(/\((\d+)\s*\/\s*(\d+)\)/) ?? [])[2] ?? 1);
    if (repeats > 1 && links < repeats) {
      fail(relReport, 'report.unevidenced_repeat', `Step ${step} claims ${met.trim()} but links ${links} transcript(s) — each repeat iteration needs its own S${step.slice(1)}-r{i} transcript`);
    }
  }
}

if (failed) process.exit(1);
const age = ageMin === null ? 'unknown age' : ageMin < 60 ? `${ageMin} min ago` : `${Math.round(ageMin / 60)} h ago`;
console.log(`ok: ${sessionId} — finalized selftest session with verifiable evidence`);
console.log(`   started ${startedAt} (${age}), finished ${finishedAt}`);
console.log('   validity is about THIS session only — it says nothing about any newer invocation');
