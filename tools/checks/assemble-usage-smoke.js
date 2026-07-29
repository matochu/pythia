#!/usr/bin/env node
/**
 * B1–B12 usage smoke for staged kernel-assemble surfaces (plan Steps 10–14).
 * Exit 0 = all gates pass; non-zero = first failure printed.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
const CLI = existsSync(join(ROOT, 'tools/kernel-assemble.js'))
  ? join(ROOT, 'tools/kernel-assemble.js')
  : join(ROOT, '.pythia/runtime/kernel-assemble.js');
const WF = ['--workflow', 'change:change.workflow'];
const ACTION = 'core:develop.action';
const SCOPE = 'kernel-plugin-architecture/assemble-reader';

const tmp = mkdtempSync(join(tmpdir(), 'pythia-assemble-smoke-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

let passed = 0;
let current = '';

function fail(id, msg) {
  console.error(`FAIL ${id}: ${msg}`);
  process.exit(1);
}

function pass(id) {
  console.log(`PASS ${id}`);
  passed++;
}

function run(...args) {
  return execFileSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runCapture(...args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], {
      encoding: 'utf8',
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (e) {
    return { status: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

// --- B1 instructions determinism ---
{
  const i1 = run('instructions', ACTION, ...WF);
  const i2 = run('instructions', ACTION, ...WF);
  if (i1 !== i2) fail('B1', 'instructions stdout not byte-identical');
  if (!i1.includes('# instructionsDigest:')) fail('B1', 'missing instructionsDigest header');
  pass('B1');
}

// --- B2 instructions rejects scope/track ---
{
  const r = runCapture('instructions', ACTION, SCOPE, ...WF);
  if (r.status === 0) fail('B2', 'expected non-zero exit, got 0');
  if (r.stdout.length > 0) fail('B2', 'expected empty stdout');
  pass('B2');
}

// --- B3 body-free input manifest ---
let listJson;
{
  const raw = run('inputs', 'list', ACTION, SCOPE, ...WF);
  listJson = JSON.parse(raw);
  if (!Array.isArray(listJson.inputs) || listJson.inputs.length < 1) fail('B3', 'no inputs');
  if (listJson.inputs.some((i) => Object.prototype.hasOwnProperty.call(i, 'content'))) fail('B3', 'manifest leaked body');
  if (!listJson.manifestDigest || !listJson.instructionsDigest) fail('B3', 'missing digests');
  pass('B3');
}

// --- B4 list/read digest equality ---
{
  const item = listJson.inputs[0];
  const readTxt = run('inputs', 'read', item.inputId, ACTION, SCOPE, ...WF);
  if (!readTxt.includes(`# inputId: ${item.inputId}`)) fail('B4', 'read missing inputId');
  if (!readTxt.includes(`# digest: ${item.digest}`)) fail('B4', 'list/read digest mismatch');

  // Multi-item: code-review action
  const crListRaw = run('inputs', 'list', 'change:code-review.action', SCOPE, ...WF);
  const crList = JSON.parse(crListRaw);
  if (crList.inputs.length < 2) fail('B4', 'code-review packet needs >=2 inputs');
  const crId = crList.inputs[0].inputId;
  const crReadRaw = run('inputs', 'read', crId, 'change:code-review.action', SCOPE, ...WF, '--format', 'json');
  const crRead = JSON.parse(crReadRaw);
  if (crRead.manifestDigest !== crList.manifestDigest) fail('B4', 'list↔read manifestDigest mismatch on multi-item');
  if (crRead.packetDigest !== crList.packetDigest) fail('B4', 'list↔read packetDigest mismatch on multi-item');
  pass('B4');
}

// --- B5 forged id ---
{
  const r = runCapture('inputs', 'read', 'inp_deadbeefdeadbeef', ACTION, SCOPE, ...WF);
  if (r.status === 0) fail('B5', 'forged id should fail');
  if (r.stdout.length > 0) fail('B5', 'forged id must leave empty stdout');
  if (!r.stderr.includes('inputs.id_unknown')) fail('B5', 'expected inputs.id_unknown');
  if (!r.stderr.includes('inputs list')) fail('B5', 'stale-id diagnostic must say re-run inputs list');
  if (!r.stderr.includes('manifestDigest:')) fail('B5', 'stale-id diagnostic must include current manifestDigest');
  pass('B5');
}

// --- B6 stale id after content change (temp SCOPES overlay) ---
{
  const smokeScopes = join(tmp, 'scopes');
  cpSync(join(ROOT, '.pythia/scopes/kernel-plugin-architecture'), join(smokeScopes, 'kernel-plugin-architecture'), { recursive: true });

  const listRaw = run('inputs', 'list', ACTION, SCOPE, ...WF, '--scopes', smokeScopes);
  const list2 = JSON.parse(listRaw);
  if (!list2.inputs[0]) fail('B6', 'empty inputs manifest under temp scopes');
  const staleId = list2.inputs[0].inputId;
  const staleSrc = list2.inputs[0].source;

  // Mutate the source
  const srcPath = join(smokeScopes, 'kernel-plugin-architecture', staleSrc);
  writeFileSync(srcPath, readFileSync(srcPath, 'utf8') + `\n# smoke-mutate ${Date.now()}\n`);

  const r = runCapture('inputs', 'read', staleId, ACTION, SCOPE, ...WF, '--scopes', smokeScopes);
  if (r.status === 0) fail('B6', 'stale id should fail after content change');
  if (r.stdout.length > 0) fail('B6', 'stale id must leave empty stdout');
  if (!r.stderr.includes('inputs.id_unknown')) fail('B6', 'expected inputs.id_unknown for stale id');
  if (!r.stderr.includes('inputs list')) fail('B6', 'stale-id diagnostic must say re-run inputs list');
  if (!r.stderr.includes('manifestDigest:')) fail('B6', 'stale-id diagnostic must include current manifestDigest');

  const list3Raw = run('inputs', 'list', ACTION, SCOPE, ...WF, '--scopes', smokeScopes);
  const list3 = JSON.parse(list3Raw);
  const freshItem = list3.inputs.find((i) => i.source === staleSrc);
  if (!freshItem) fail('B6', 'fresh source missing from list');
  if (freshItem.inputId === staleId) fail('B6', 'fresh id should differ after content change');

  run('inputs', 'read', freshItem.inputId, ACTION, SCOPE, ...WF, '--scopes', smokeScopes);
  pass('B6');
}

// --- B7 compatibility digest equivalence + JSON aliases ---
{
  const full = JSON.parse(run('assemble', ACTION, SCOPE, ...WF, '--format', 'json'));
  const instr = JSON.parse(run('instructions', ACTION, ...WF, '--format', 'json'));
  if (instr.closureDigest !== full.closureDigest) fail('B7', 'closure digest mismatch');
  if (instr.instructionsDigest !== instr.closureDigest) fail('B7', 'instr alias mismatch');
  if (full.instructionsDigest !== full.closureDigest) fail('B7', 'full alias mismatch');
  if (full.manifestDigest !== full.packetDigest) fail('B7', 'manifest/packet alias mismatch');
  if (listJson.manifestDigest !== full.packetDigest) fail('B7', 'list/full packetDigest mismatch');
  if (!full.instructionsDigest || !full.manifestDigest) fail('B7', 'missing aliases');
  pass('B7');
}

// --- B8 empty stdout on failure paths ---
{
  const r = runCapture('assemble', 'develop', SCOPE, ...WF);
  if (r.status === 0) fail('B8', 'unqualified assemble should fail');
  if (r.stdout.length > 0) fail('B8', 'unqualified assemble must leave empty stdout');
  pass('B8');
}

// --- B9 --section reads: unique, ambiguous, missing ---
{
  // Unique: Acceptance on the plan
  const planItem = listJson.inputs.find((i) => i.source.includes('plan'));
  if (!planItem) fail('B9', 'no plan item in manifest');
  const accRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--section', 'Acceptance', '--format', 'json');
  const acc = JSON.parse(accRaw);
  if (!acc.ok) fail('B9', 'section Acceptance not ok');
  if (!acc.selections || acc.selections.length !== 1) fail('B9', 'expected selections[1]');
  if (acc.selections[0].heading !== 'Acceptance') fail('B9', 'heading mismatch');
  if (acc.selections[0].selection !== 'section:Acceptance') fail('B9', 'selection mismatch');
  if (!acc.selections[0].content.includes('- [')) fail('B9', 'section content missing checkboxes');
  if (!acc.manifest || acc.manifest.length === 0) fail('B9', 'manifest missing');
  if (acc.manifest[0].content !== undefined) fail('B9', 'manifest must be body-free');
  if (acc.manifestDigest !== listJson.manifestDigest) fail('B9', 'manifest digest mismatch');

  // Ambiguous: Round (develop artifact has many rounds) via code-review action
  const crListRaw = run('inputs', 'list', 'change:code-review.action', SCOPE, ...WF);
  const crList = JSON.parse(crListRaw);
  const devItem = crList.inputs.find((i) => i.source.includes('develop.md'));
  if (!devItem) fail('B9', 'no develop item in cr manifest');
  const ambR = runCapture('inputs', 'read', devItem.inputId, 'change:code-review.action', SCOPE, ...WF, '--section', 'Round', '--format', 'json');
  if (ambR.status === 0) fail('B9', 'ambiguous section should fail');
  if (ambR.stdout.length > 0) fail('B9', 'ambiguous section must leave empty stdout');
  if (!ambR.stderr.includes('section_ambiguous')) fail('B9', 'expected section_ambiguous');

  // Missing
  const missR = runCapture('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--section', 'NoSuchHeadingXYZ', '--format', 'json');
  if (missR.status === 0) fail('B9', 'missing section should fail');
  if (missR.stdout.length > 0) fail('B9', 'missing section must leave empty stdout');
  if (!missR.stderr.includes('section_missing')) fail('B9', 'expected section_missing');
  pass('B9');
}

// --- B10 multi-section, whole-file manifest, duplicate rejection ---
{
  const planItem = listJson.inputs.find((i) => i.source.includes('plan'));
  if (!planItem) fail('B10', 'no plan item in manifest');

  // Multi-section: Acceptance + Out of scope
  const multiRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--section', 'Acceptance', '--section', 'Out of scope', '--format', 'json');
  const multi = JSON.parse(multiRaw);
  if (!multi.ok) fail('B10', 'multi-section not ok');
  if (multi.selections.length !== 2) fail('B10', `expected 2 selections, got ${multi.selections.length}`);
  if (multi.selections[0].heading !== 'Acceptance') fail('B10', 'first selection heading');
  if (multi.selections[1].heading !== 'Out of scope') fail('B10', 'second selection heading');
  if (!multi.manifest || multi.manifest.length === 0) fail('B10', 'manifest missing');
  if (multi.manifest[0].content !== undefined) fail('B10', 'manifest must be body-free');
  if (multi.manifestDigest !== listJson.manifestDigest) fail('B10', 'manifest digest != list digest');

  // Whole-file read carries manifest
  const wholeRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--format', 'json');
  const whole = JSON.parse(wholeRaw);
  if (!whole.manifest || whole.manifest.length === 0) fail('B10', 'whole-file missing manifest');
  if (whole.manifest[0].content !== undefined) fail('B10', 'whole-file manifest must be body-free');
  if (whole.manifestDigest !== listJson.manifestDigest) fail('B10', 'whole-file manifest digest mismatch');

  // Duplicate rejection
  const dupR = runCapture('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--section', 'Acceptance', '--section', 'acceptance', '--format', 'json');
  if (dupR.status === 0) fail('B10', 'duplicate query should fail');
  if (dupR.stdout.length > 0) fail('B10', 'duplicate must leave empty stdout');
  if (!dupR.stderr.includes('duplicate_query')) fail('B10', 'expected duplicate_query');

  // One valid + one invalid fails entirely
  const mixR = runCapture('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--section', 'Acceptance', '--section', 'NoSuchXYZ', '--format', 'json');
  if (mixR.status === 0) fail('B10', 'mixed valid+invalid should fail');
  if (mixR.stdout.length > 0) fail('B10', 'mixed must leave empty stdout');

  // Text mode carries manifest
  const textRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--section', 'Acceptance', '--section', 'Out of scope');
  if (!textRaw.includes('# --- manifest ---')) fail('B10', 'text missing manifest header');
  if (!textRaw.includes('# --- end manifest ---')) fail('B10', 'text missing manifest footer');

  pass('B10');
}

// --- B11 file metadata envelope + list metadata map ---
{
  // List exposes compact metadata for develop/plan artifacts
  const listMeta = listJson.inputs.map((i) => i.metadata);
  if (!listMeta.some((m) => m && typeof m === 'object' && m.status)) {
    fail('B11', 'inputs list should expose compact metadata for at least one artifact with ## Metadata');
  }

  const planItem = listJson.inputs.find((i) => i.source.includes('plan'));
  if (!planItem) fail('B11', 'no plan item');
  if (!planItem.metadata || !planItem.metadata.status) fail('B11', 'plan list entry missing metadata map');

  // Whole-file read returns artifactMetadata envelope
  const wholeRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--format', 'json');
  const whole = JSON.parse(wholeRaw);
  if (!whole.artifactMetadata || whole.artifactMetadata.status !== planItem.metadata.status) {
    fail('B11', 'whole-file missing matching artifactMetadata');
  }
  if (!whole.metadataContent || !whole.metadataContent.includes('## Metadata')) {
    fail('B11', 'whole-file missing metadataContent');
  }
  if (!whole.metadataDigest || !whole.metadataDigest.startsWith('sha256:')) {
    fail('B11', 'whole-file missing metadataDigest');
  }

  // Multi-section: metadata envelope present, Metadata not in selections unless requested
  const multiRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--section', 'Acceptance', '--section', 'Out of scope', '--format', 'json');
  const multi = JSON.parse(multiRaw);
  if (!multi.artifactMetadata) fail('B11', 'multi-section missing artifactMetadata');
  if (multi.selections.some((s) => s.heading === 'Metadata')) {
    fail('B11', 'metadata must not appear in selections[] unless explicitly requested');
  }
  if (multi.selections.length !== 2) fail('B11', 'selections length changed by metadata envelope');

  // Text mode: kind=metadata frame before body
  const textRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--section', 'Acceptance');
  if (!textRaw.includes('kind=metadata')) fail('B11', 'text missing kind=metadata frame');
  const metaIdx = textRaw.indexOf('kind=metadata');
  const packetIdx = textRaw.indexOf('kind=packet');
  if (metaIdx < 0 || packetIdx < 0 || metaIdx > packetIdx) {
    fail('B11', 'metadata frame must precede packet body frames');
  }

  // code-review develop artifact also has metadata
  const crListRaw = run('inputs', 'list', 'change:code-review.action', SCOPE, ...WF);
  const crList = JSON.parse(crListRaw);
  const developItem = crList.inputs.find((i) => i.source.includes('develop.md'));
  if (!developItem) fail('B11', 'no develop item');
  if (!developItem.metadata) fail('B11', 'develop list entry missing metadata');
  const crReadRaw = run('inputs', 'read', developItem.inputId, 'change:code-review.action', SCOPE, ...WF,
    '--section', 'Metadata', '--format', 'json');
  const crRead = JSON.parse(crReadRaw);
  if (!crRead.artifactMetadata) fail('B11', 'develop read missing artifactMetadata');
  // Explicit --section Metadata may appear in selections; envelope is still separate
  if (!crRead.metadataContent) fail('B11', 'develop read missing metadataContent');

  pass('B11');
}

// --- B12 heading indexes in list + read --headings ---
{
  const planItem = listJson.inputs.find((i) => i.source.includes('plan'));
  if (!planItem) fail('B12', 'no plan item in core:develop list');
  if (!Array.isArray(planItem.headings) || planItem.headings.length < 1) {
    fail('B12', 'plan list entry missing headings[]');
  }
  if (!planItem.headingsDigest?.startsWith('sha256:')) fail('B12', 'missing headingsDigest on list item');

  const headingsRaw = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--headings', '--format', 'json');
  const headingsRead = JSON.parse(headingsRaw);
  if (JSON.stringify(headingsRead.headings) !== JSON.stringify(planItem.headings)) {
    fail('B12', 'read --headings index differs from list manifest item');
  }
  if (headingsRead.content) fail('B12', '--headings must not return artifact body');
  if (headingsRead.selections) fail('B12', '--headings must not return selections');

  const conflict = runCapture('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF,
    '--headings', '--section', 'Acceptance');
  if (conflict.status === 0) fail('B12', 'expected non-zero for --headings + --section');
  if (conflict.stdout.length > 0) fail('B12', 'conflict should have empty stdout');
  if (!conflict.stderr.includes('read.headings_conflict')) fail('B12', 'missing headings_conflict diagnostic');

  const textHeadings = run('inputs', 'read', planItem.inputId, ACTION, SCOPE, ...WF, '--headings');
  if (!textHeadings.includes('kind=headings')) fail('B12', 'text missing kind=headings frame');
  if (textHeadings.includes('kind=packet')) fail('B12', 'text --headings must not include packet body');

  const crListRaw = run('inputs', 'list', 'change:code-review.action', SCOPE, ...WF);
  const crDevelop = JSON.parse(crListRaw).inputs.find((i) => i.source.includes('develop.md'));
  if (!crDevelop?.headings?.some((h) => h.text.includes('Round D19'))) {
    fail('B12', 'code-review develop headings missing Round D19');
  }
  const latestRound = crDevelop.headings.filter((h) => /^Round D\d+/.test(h.text)).at(-1);
  if (!latestRound?.text.includes('D20')) fail('B12', 'develop headings should expose latest Round D20');

  pass('B12');
}

console.log(`assemble-usage-smoke: B1–B12 passed (${passed}/12)`);
