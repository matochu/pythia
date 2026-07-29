#!/usr/bin/env node
/**
 * Thin CLI for static plugin-closure assembly (layers 1–7) + track work packet.
 *
 * Agent-facing (P12 staged recipe):
 *   instructions <namespace:id.action> --workflow <namespace:id.workflow>
 *   inputs list <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow>
 *   inputs read <inputId> <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow>
 *
 * Compatibility composition (not the skill normal path):
 *   assemble <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow>
 *
 * Helpers: list | explain | read
 * Lap-2 introspection: plugins | workflow | deps | resolve
 *
 * Source of order: meta:links §Assembly. Identity resolution stays skill-side.
 */

import { resolve } from 'node:path';
import {
  assemble,
  inspectPlugins,
  inspectResolve,
  inspectDeps,
  inspectWorkflow,
} from './lib/kernel-assemble/index.js';
import {
  extractMarkdownSection,
  extractArtifactMetadata,
  extractMarkdownHeadings,
  headingsDigest,
  formatBeginDelimiter,
  formatEndDelimiter,
} from './lib/kernel-assemble/bundle.js';
import { contentDigest } from './lib/kernel-assemble/digest.js';
import { projectRoot } from './lib/repo-root.js';

const HELPERS = new Set(['list', 'explain']);
const INTROSPECT = new Set(['plugins', 'workflow', 'deps', 'resolve']);
const PRIMARY = 'assemble';

function usage() {
  console.error(`Usage:
  node .pythia/runtime/kernel-assemble.js instructions <namespace:id.action> --workflow <namespace:id.workflow> [--format text|json]
  node .pythia/runtime/kernel-assemble.js inputs list <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow>
  node .pythia/runtime/kernel-assemble.js inputs read <inputId> <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow> [--format text|json] [--headings] [--section <query> …]
  node .pythia/runtime/kernel-assemble.js assemble <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow> [--format text|json]  (compat)
  node .pythia/runtime/kernel-assemble.js list|explain <namespace:id.action> <scope>/<track> --workflow <namespace:id.workflow>

Normal skills use instructions → inputs list → inputs read. assemble remains compatibility composition only.
Canonical machine transport: direct node on this runtime binary (not npm lifecycle stdout).`);
}

function parseArgs(argv) {
  const args = { format: null, positional: [], sections: [], headings: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--workflow') args.workflow = argv[++i];
    else if (a === '--format') args.format = argv[++i] || null;
    else if (a === '--scopes') args.scopes = argv[++i];
    else if (a === '--root') args.root = argv[++i];
    else if (a === '--section') args.sections.push(argv[++i]);
    else if (a === '--headings') args.headings = true;
    else if (a.startsWith('-')) throw new Error(`unknown flag '${a}'`);
    else args.positional.push(a);
  }
  return args;
}

/** Strip bodies for control-plane JSON — never duplicate with bundle. */
function toAssembleJson(result) {
  const stripBody = ({ content, abs, ...rest }) => rest;
  return {
    ok: true,
    request: result.request,
    files: result.files.map(stripBody),
    packet: {
      items: result.packet.items.map(stripBody),
      packetDigest: result.packet.packetDigest,
    },
    bundle: result.bundle.text,
    toc: result.toc,
    closureDigest: result.closureDigest,
    instructionsDigest: result.instructionsDigest ?? result.closureDigest,
    packetDigest: result.packetDigest,
    manifestDigest: result.manifestDigest ?? result.packetDigest,
    bundleDigest: result.bundleDigest,
    tokenEstimate: result.tokenEstimate,
    diagnostics: result.diagnostics,
    resolverVersion: result.resolverVersion,
    assemblyStandard: result.assemblyStandard,
    staticLayers: result.staticLayers,
    runtimeLayersExcluded: result.runtimeLayersExcluded,
  };
}

function resolveRoot(args) {
  return resolve(args.root ?? projectRoot(process.cwd()));
}

function parseScopeTrack(scopeTrack) {
  const slash = scopeTrack.indexOf('/');
  if (slash <= 0 || slash === scopeTrack.length - 1) {
    throw new Error(`scope/track must look like '<scope-id>/<track>', got '${scopeTrack}'`);
  }
  return { scopeId: scopeTrack.slice(0, slash), track: scopeTrack.slice(slash + 1) };
}

function failClosed(result) {
  for (const err of result.errors ?? []) {
    const enabled = err.enabled ? ` enabled=[${err.enabled.join(', ')}]` : '';
    console.error(`[${err.code}] ${err.message}${enabled}`);
  }
  for (const d of result.diagnostics ?? []) {
    console.error(`[diag ${d.code}] ${d.message}`);
  }
  process.exit(1);
}

function runInstructions(args) {
  if (args.positional.length !== 1 || !args.workflow) {
    console.error('instructions expects exactly <action> --workflow <namespace:id.workflow> (no scope/track)');
    usage();
    process.exit(2);
  }
  if (args.positional[0].includes('/')) {
    console.error('instructions rejects scope/track; use inputs for dynamic track material');
    process.exit(2);
  }
  const format = args.format ?? 'text';
  if (!['json', 'text'].includes(format)) {
    console.error(`--format must be json or text, got '${format}'`);
    process.exit(2);
  }
  const result = assemble({
    root: resolveRoot(args),
    action: args.positional[0],
    workflow: args.workflow,
    surface: 'instructions',
    scopesRoot: args.scopes ? resolve(args.scopes) : undefined,
  });
  if (!result.ok) failClosed(result);
  for (const d of result.diagnostics) console.error(`[diag ${d.code}] ${d.message}`);
  if (format === 'json') {
    console.log(JSON.stringify(toAssembleJson(result), null, 2));
    return;
  }
  console.log(`# kernel-assemble ${result.resolverVersion} surface=instructions`);
  console.log(`# standard: ${result.assemblyStandard}`);
  console.log(`# instructionsDigest: ${result.instructionsDigest}`);
  console.log(`# closureDigest: ${result.closureDigest}`);
  console.log(`# bundleDigest: ${result.bundleDigest}`);
  console.log(`# tokenEstimate: ${result.tokenEstimate.value} (${result.tokenEstimate.method})`);
  if (result.toc) {
    console.log('');
    console.log(result.toc);
  }
  console.log('');
  console.log(result.bundle.text);
}

function renderManifestText(manifest) {
  console.log('# --- manifest ---');
  for (const m of manifest) {
    const opt = m.optional ? ' (optional)' : '';
    const metaHint = m.metadata
      ? ` meta=${Object.entries(m.metadata).map(([k, v]) => `${k}:${v}`).join(',')}`
      : '';
    console.log(`# ${m.inputId}  ${m.digest}  ${m.utf8Bytes}B${opt}${metaHint}`);
  }
  console.log('# --- end manifest ---');
}

/** Compact body-free manifest entry from a packet item. */
function toManifestEntry(p) {
  const content = p.content ?? '';
  const meta = extractArtifactMetadata(content);
  const headings = extractMarkdownHeadings(content);
  return {
    inputId: p.inputId,
    source: p.source,
    name: p.source,
    role: p.role,
    reason: p.reason,
    optional: Boolean(p.optional),
    selection: p.selection,
    utf8Bytes: Buffer.byteLength(content, 'utf8'),
    tokenEstimate: Math.ceil(Buffer.byteLength(content, 'utf8') / 4),
    digest: p.digest,
    exports: [],
    metadata: meta ? meta.map : null,
    headings,
    headingsDigest: headingsDigest(headings),
  };
}

function runInputs(args) {
  const sub = args.positional[0];
  if (sub !== 'list' && sub !== 'read') {
    console.error(`inputs expects 'list' or 'read', got '${sub ?? ''}'`);
    usage();
    process.exit(2);
  }
  args.positional.shift();

  if (sub === 'list') {
    if (args.positional.length !== 2 || !args.workflow) {
      console.error('inputs list expects <action> <scope>/<track> --workflow <workflow>');
      usage();
      process.exit(2);
    }
    const [action, scopeTrack] = args.positional;
    const { scopeId, track } = parseScopeTrack(scopeTrack);
    const result = assemble({
      root: resolveRoot(args),
      action,
      workflow: args.workflow,
      scopeId,
      track,
      surface: 'inputs',
      scopesRoot: args.scopes ? resolve(args.scopes) : undefined,
    });
    if (!result.ok) failClosed(result);
    for (const d of result.diagnostics) console.error(`[diag ${d.code}] ${d.message}`);
    console.log(JSON.stringify({
      ok: true,
      request: result.request,
      manifestDigest: result.manifestDigest,
      packetDigest: result.packetDigest,
      instructionsDigest: result.instructionsDigest,
      inputs: result.packet.items.map(toManifestEntry),
      resolverVersion: result.resolverVersion,
      assemblyStandard: result.assemblyStandard,
    }, null, 2));
    return;
  }

  // inputs read
  if (args.positional.length !== 3 || !args.workflow) {
    console.error('inputs read expects <inputId> <action> <scope>/<track> --workflow <workflow>');
    usage();
    process.exit(2);
  }
  const format = args.format ?? 'text';
  if (!['json', 'text'].includes(format)) {
    console.error(`--format must be json or text, got '${format}'`);
    process.exit(2);
  }
  const [inputId, action, scopeTrack] = args.positional;
  const { scopeId, track } = parseScopeTrack(scopeTrack);
  const result = assemble({
    root: resolveRoot(args),
    action,
    workflow: args.workflow,
    scopeId,
    track,
    surface: 'inputs',
    inputId,
    scopesRoot: args.scopes ? resolve(args.scopes) : undefined,
  });
  if (!result.ok) failClosed(result);
  for (const d of result.diagnostics) console.error(`[diag ${d.code}] ${d.message}`);
  const item = result.packet.items[0];

  // Full body-free manifest (same shape as inputs list)
  const manifestSource = result.manifestItems ?? result.packet.items;
  const manifest = manifestSource.map(toManifestEntry);

  // Metadata envelope for the selected input (not an implicit --section)
  const artifactMeta = extractArtifactMetadata(item.content ?? '');

  const sections = args.sections;
  const headings = extractMarkdownHeadings(item.content ?? '');
  const hDigest = headingsDigest(headings);

  if (args.headings && sections.length > 0) {
    console.error('[read.headings_conflict] --headings cannot be combined with --section');
    process.exit(1);
  }

  if (args.headings) {
    if (format === 'json') {
      console.log(JSON.stringify({
        ok: true,
        inputId: item.inputId,
        source: item.source,
        role: item.role,
        optional: Boolean(item.optional),
        artifactMetadata: artifactMeta ? artifactMeta.map : null,
        metadataContent: artifactMeta ? artifactMeta.content : null,
        metadataDigest: artifactMeta ? artifactMeta.digest : null,
        headings,
        headingsDigest: hDigest,
        manifest,
        manifestDigest: result.manifestDigest,
        packetDigest: result.packetDigest,
        instructionsDigest: result.instructionsDigest,
        closureDigest: result.closureDigest,
      }, null, 2));
      return;
    }
    console.log(`# kernel-assemble ${result.resolverVersion} surface=inputs-read-headings`);
    console.log(`# inputId: ${item.inputId}`);
    console.log(`# headingsDigest: ${hDigest}`);
    console.log(`# manifestDigest: ${result.manifestDigest}`);
    console.log('');
    renderManifestText(manifest);
    if (artifactMeta) {
      console.log('');
      console.log(formatBeginDelimiter({
        source: item.source,
        role: item.role,
        selection: 'section:Metadata',
        digest: artifactMeta.digest,
      }, 'metadata'));
      console.log(artifactMeta.content);
      console.log(formatEndDelimiter(item.source));
    }
    console.log('');
    console.log(formatBeginDelimiter({
      source: item.source,
      role: item.role,
      digest: hDigest,
      count: headings.length,
    }, 'headings'));
    console.log(JSON.stringify(headings, null, 2));
    console.log(formatEndDelimiter(item.source));
    return;
  }

  // Reject duplicate queries
  if (sections.length > 0) {
    const seen = new Set();
    for (const q of sections) {
      if (seen.has(q.toLowerCase())) {
        console.error(`[read.duplicate_query] duplicate --section query: '${q}'`);
        process.exit(1);
      }
      seen.add(q.toLowerCase());
    }
  }

  if (sections.length === 0) {
    // Whole-file read with metadata envelope + manifest
    if (format === 'json') {
      console.log(JSON.stringify({
        ok: true,
        inputId: item.inputId,
        source: item.source,
        role: item.role,
        selection: item.selection,
        digest: item.digest,
        optional: Boolean(item.optional),
        artifactMetadata: artifactMeta ? artifactMeta.map : null,
        metadataContent: artifactMeta ? artifactMeta.content : null,
        metadataDigest: artifactMeta ? artifactMeta.digest : null,
        content: item.content,
        manifest,
        manifestDigest: result.manifestDigest,
        packetDigest: result.packetDigest,
        instructionsDigest: result.instructionsDigest,
        closureDigest: result.closureDigest,
      }, null, 2));
      return;
    }
    console.log(`# kernel-assemble ${result.resolverVersion} surface=inputs-read`);
    console.log(`# inputId: ${item.inputId}`);
    console.log(`# digest: ${item.digest}`);
    console.log(`# manifestDigest: ${result.manifestDigest}`);
    console.log('');
    renderManifestText(manifest);
    if (artifactMeta) {
      console.log('');
      console.log(formatBeginDelimiter({
        source: item.source,
        role: item.role,
        selection: 'section:Metadata',
        digest: artifactMeta.digest,
      }, 'metadata'));
      console.log(artifactMeta.content);
      console.log(formatEndDelimiter(item.source));
    }
    console.log('');
    console.log(formatBeginDelimiter(item, 'packet'));
    console.log(item.content);
    console.log(formatEndDelimiter(item.source));
    return;
  }

  // Section read: extract all requested sections, fail-closed on any error
  const selections = [];
  for (const query of sections) {
    const extracted = extractMarkdownSection(item.content, query);
    if (!extracted.ok) {
      console.error(`[${extracted.code}] ${extracted.message}`);
      process.exit(1);
    }
    const sDigest = contentDigest(extracted.content);
    selections.push({
      query,
      heading: extracted.heading,
      selection: `section:${extracted.heading}`,
      digest: sDigest,
      content: extracted.content,
    });
  }

  if (format === 'json') {
    console.log(JSON.stringify({
      ok: true,
      inputId: item.inputId,
      source: item.source,
      role: item.role,
      optional: Boolean(item.optional),
      artifactMetadata: artifactMeta ? artifactMeta.map : null,
      metadataContent: artifactMeta ? artifactMeta.content : null,
      metadataDigest: artifactMeta ? artifactMeta.digest : null,
      selections: selections.map((s) => ({
        query: s.query,
        heading: s.heading,
        selection: s.selection,
        digest: s.digest,
        content: s.content,
      })),
      manifest,
      manifestDigest: result.manifestDigest,
      packetDigest: result.packetDigest,
      instructionsDigest: result.instructionsDigest,
      closureDigest: result.closureDigest,
    }, null, 2));
    return;
  }

  // Text mode: manifest, metadata envelope, then each section frame
  console.log(`# kernel-assemble ${result.resolverVersion} surface=inputs-read`);
  console.log(`# inputId: ${item.inputId}`);
  console.log(`# sections: ${selections.map((s) => s.heading).join(', ')}`);
  console.log(`# manifestDigest: ${result.manifestDigest}`);
  console.log('');
  renderManifestText(manifest);
  if (artifactMeta) {
    console.log('');
    console.log(formatBeginDelimiter({
      source: item.source,
      role: item.role,
      selection: 'section:Metadata',
      digest: artifactMeta.digest,
    }, 'metadata'));
    console.log(artifactMeta.content);
    console.log(formatEndDelimiter(item.source));
  }
  for (const s of selections) {
    console.log('');
    console.log(formatBeginDelimiter({ ...item, selection: s.selection, digest: s.digest }, 'packet'));
    console.log(s.content);
    console.log(formatEndDelimiter(item.source));
  }
}

function runAssemble(args, mode) {
  if (args.positional.length !== 2 || !args.workflow) {
    if (args.positional.length !== 2) {
      console.error(`expected exactly <action> <scope>/<track>, got ${args.positional.length} positional arguments`);
    }
    usage();
    process.exit(2);
  }
  const format = args.format ?? (mode === 'assemble' ? 'text' : 'json');
  if (mode === 'assemble' && !['json', 'text'].includes(format)) {
    console.error(`--format must be json or text, got '${format}'`);
    process.exit(2);
  }
  if ((mode === 'list' || mode === 'explain') && args.format != null && args.format !== 'json') {
    console.error(`${mode} is JSON-only; omit --format or pass --format json`);
    process.exit(2);
  }
  const [action, scopeTrack] = args.positional;
  const { scopeId, track } = parseScopeTrack(scopeTrack);
  const root = resolveRoot(args);
  const result = assemble({
    root,
    action,
    workflow: args.workflow,
    scopeId,
    track,
    scopesRoot: args.scopes ? resolve(args.scopes) : undefined,
  });

  if (!result.ok) {
    for (const err of result.errors) {
      const enabled = err.enabled ? ` enabled=[${err.enabled.join(', ')}]` : '';
      console.error(`[${err.code}] ${err.message}${enabled}`);
    }
    for (const d of result.diagnostics ?? []) {
      console.error(`[diag ${d.code}] ${d.message}`);
    }
    // P10: non-zero exits never write to stdout (any command/format).
    process.exit(1);
  }

  if (mode === 'list') {
    console.log(JSON.stringify({
      ok: true,
      request: result.request,
      sources: [
        ...result.files.map((f) => ({
          kind: 'static',
          source: f.source ?? f.path,
          path: f.path,
          layer: f.layer,
          role: f.role,
          anchor: f.anchor,
          selection: f.selection,
          digest: f.digest,
          reason: f.reason,
          utf8Bytes: Buffer.byteLength(f.content, 'utf8'),
          tokenEstimate: Math.ceil(Buffer.byteLength(f.content, 'utf8') / 4),
        })),
        ...result.packet.items.map((p) => ({
          kind: 'packet',
          source: p.source,
          role: p.role,
          anchor: p.anchor,
          selection: p.selection,
          digest: p.digest,
          reason: p.reason,
          utf8Bytes: Buffer.byteLength(p.content ?? '', 'utf8'),
          tokenEstimate: Math.ceil(Buffer.byteLength(p.content ?? '', 'utf8') / 4),
        })),
      ],
      closureDigest: result.closureDigest,
      packetDigest: result.packetDigest,
      bundleDigest: result.bundleDigest,
      resolverVersion: result.resolverVersion,
      assemblyStandard: result.assemblyStandard,
    }, null, 2));
    return;
  }

  if (mode === 'explain') {
    console.log(JSON.stringify({
      ok: true,
      request: result.request,
      sources: [
        ...result.files.map((f) => ({
          kind: 'static',
          source: f.source ?? f.path,
          path: f.path,
          ref: f.ref,
          layer: f.layer,
          role: f.role,
          anchor: f.anchor,
          selection: f.selection,
          digest: f.digest,
          inclusion: f.reason,
        })),
        ...result.packet.items.map((p) => ({
          kind: 'packet',
          source: p.source,
          role: p.role,
          anchor: p.anchor,
          digest: p.digest,
          inclusion: p.reason,
          selection: p.selection,
        })),
      ],
      closureDigest: result.closureDigest,
      packetDigest: result.packetDigest,
      bundleDigest: result.bundleDigest,
      resolverVersion: result.resolverVersion,
      assemblyStandard: result.assemblyStandard,
    }, null, 2));
    return;
  }

  // assemble — text is default agent context; json is control-plane
  for (const d of result.diagnostics) {
    console.error(`[diag ${d.code}] ${d.message}`);
  }
  if (format === 'json') {
    console.log(JSON.stringify(toAssembleJson(result), null, 2));
  } else {
    console.log(`# kernel-assemble ${result.resolverVersion}`);
    console.log(`# standard: ${result.assemblyStandard}`);
    console.log(`# closureDigest: ${result.closureDigest}`);
    console.log(`# packetDigest: ${result.packetDigest ?? '-'}`);
    console.log(`# bundleDigest: ${result.bundleDigest}`);
    console.log(`# tokenEstimate: ${result.tokenEstimate.value} (${result.tokenEstimate.method}; static=${result.tokenEstimate.static.value} packet=${result.tokenEstimate.packet.value} bundle=${result.tokenEstimate.bundle.value})`);
    if (result.toc) {
      console.log('');
      console.log(result.toc);
    }
    console.log('');
    console.log(result.bundle.text);
  }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    usage();
    process.exit(2);
  }

  if (args.help || args.positional.length === 0) {
    usage();
    process.exit(args.help ? 0 : 2);
  }

  const command = args.positional[0];

  if (INTROSPECT.has(command)) {
    args.positional.shift();
    try {
      const root = resolveRoot(args);
      const value = command === 'plugins' ? inspectPlugins(root)
        : command === 'workflow' ? inspectWorkflow(root, args.positional[0])
          : command === 'deps' ? inspectDeps(root, args.positional[0])
            : inspectResolve(root, args.positional[0]);
      console.log(JSON.stringify(value, null, 2));
      process.exit(0);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  }

  if (command === 'instructions') {
    args.positional.shift();
    try {
      runInstructions(args);
    } catch (e) {
      console.error(e.message);
      usage();
      process.exit(2);
    }
    return;
  }

  if (command === 'inputs') {
    args.positional.shift();
    try {
      runInputs(args);
    } catch (e) {
      console.error(e.message);
      usage();
      process.exit(2);
    }
    return;
  }

  if (command === PRIMARY || HELPERS.has(command)) {
    args.positional.shift();
    try {
      runAssemble(args, command);
    } catch (e) {
      console.error(e.message);
      usage();
      process.exit(2);
    }
    return;
  }

  console.error(`unknown command '${command}'`);
  usage();
  process.exit(2);
}

main();
