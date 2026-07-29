/**
 * Static plugin-closure assembly (meta:links §Assembly layers 1–7).
 * Sessions (8) and Blocks (9) are runtime-only — never returned here.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadZones, zone } from '../paths.js';
import { contextRefsForAction, workflowActions } from './context.js';
import {
  RESOLVER_VERSION,
  computeClosureDigest,
  computePacketDigest,
  contentDigest,
  snapshotInputId,
} from './digest.js';
import {
  computeBundleDigest,
  estimateBundleSizes,
  renderBundle,
  renderToc,
} from './bundle.js';
import {
  dependsOnClosure,
  listGlossaryAndRules,
  loadManifest,
  parseRegistry,
} from './registry.js';
import { parseQualifiedRef, resolveItemRef, siblingTemplatePath } from './resolve.js';
import {
  expandWorkPacket,
  extractActionFence,
  parseReadsFromActionFence,
} from './packet.js';

const LAYER_REASON = {
  1: 'assembly layer 1 (paths.md)',
  2: 'assembly layer 2 (registry.md)',
  3: 'assembly layer 3 (plugin manifest in depends-on closure)',
  4: 'assembly layer 4 (glossary/rule in depends-on closure)',
  5: 'assembly layer 5 (workflow)',
  6: 'assembly layer 6 (action card or sibling template)',
  7: 'assembly layer 7 (Context-bound standard)',
};

/**
 * @typedef {object} AssembleRequest
 * @property {string} root - project root
 * @property {string} action - namespace:id.action
 * @property {string} workflow - namespace:id.workflow
 * @property {string} [scopeId]
 * @property {string} [track]
 * @property {'full'|'instructions'|'inputs'} [surface] - full=compat assemble; instructions=static only; inputs=packet only
 * @property {string} [inputId] - when surface=inputs, optionally filter to one manifest id
 * @property {string} [scopesRoot] - injected SCOPES override
 * @property {string} [pathsMd] - override paths.md path
 * @property {string} [kernelRoot] - override KERNEL root
 */

/**
 * Opaque snapshot id for a dynamic input (P13): source + digest + selection.
 * @param {string} source
 * @param {string} digest
 * @param {string} [selection]
 */
export function inputIdForSource(source, digest, selection = 'whole-file') {
  return snapshotInputId(source, digest, selection);
}

/**
 * @param {AssembleRequest} req
 */
export function assemble(req) {
  const diagnostics = [];
  const errors = [];
  const surface = req.surface ?? 'full';

  const actionParsed = parseQualifiedRef(req.action);
  if (!actionParsed || actionParsed.kind !== 'action') {
    return fail(req, [{
      code: 'request.action_unqualified',
      message: `action must be fully qualified namespace:id.action, got '${req.action}'`,
    }]);
  }
  const workflowParsed = parseQualifiedRef(req.workflow);
  if (!workflowParsed || workflowParsed.kind !== 'workflow') {
    return fail(req, [{
      code: 'request.workflow_unqualified',
      message: `workflow must be fully qualified namespace:id.workflow, got '${req.workflow}'`,
    }]);
  }

  if (surface !== 'instructions') {
    if (!req.scopeId || !req.track) {
      return fail(req, [{
        code: 'request.scope_track_required',
        message: 'scope/track is required (e.g. my-scope/my-track)',
      }]);
    }
    const slug = /^[a-z0-9][a-z0-9_-]*$/i;
    if (!slug.test(req.scopeId) || !slug.test(req.track)) {
      return fail(req, [{
        code: 'request.scope_track_invalid',
        message: `scope and track must be simple slugs, got '${req.scopeId}/${req.track}'`,
      }]);
    }
  }

  // Layer 1 — paths.md → KERNEL / SCOPES zones
  const zones = loadZones(req.root);
  const kernelEntries = zone(zones, 'Kernel');
  const scopesEntries = zone(zones, 'Scopes');
  const pathsMdPath = req.pathsMd
    ?? [join(req.root, '.pythia', 'config', 'paths.md'), join(req.root, '.pythia', 'paths.md')]
      .find((p) => existsSync(p));

  if (!pathsMdPath || !existsSync(pathsMdPath)) {
    return fail(req, [{
      code: 'paths.missing',
      message: 'paths.md not found under .pythia/config/',
    }]);
  }

  const kernelRel = kernelEntries[0]?.path ?? '.pythia/kernel';
  const scopesRel = scopesEntries[0]?.path ?? '.pythia/scopes';
  const kernelRoot = resolve(req.kernelRoot ?? join(req.root, kernelRel));
  const scopesRoot = resolve(req.scopesRoot ?? join(req.root, scopesRel));

  /** @type {Array<{ layer: number, role: string, rel: string, abs: string, ref?: string }>} */
  const files = [];

  const pushFile = (layer, role, abs, rel, ref) => {
    if (!existsSync(abs)) {
      errors.push({
        code: 'file.missing',
        message: `required assembly file missing: ${rel}`,
        dependent: ref ?? rel,
        enabled: enabledSnapshot,
      });
      return;
    }
    files.push({ layer, role, rel, abs, ref });
  };

  // Relative path for paths.md from project root
  const pathsRel = pathsMdPath.startsWith(req.root)
    ? pathsMdPath.slice(req.root.length).replace(/^[\\/]/, '').split('\\').join('/')
    : pathsMdPath;
  pushFile(1, 'paths', pathsMdPath, pathsRel, 'paths.md');

  // Layer 2 — registry.md
  const registryAbs = join(kernelRoot, 'registry.md');
  let enabled = [];
  let enabledSnapshot = [];
  if (!existsSync(registryAbs)) {
    errors.push({
      code: 'registry.missing',
      message: 'KERNEL/registry.md not found',
      dependent: req.workflow,
      enabled: [],
    });
  } else {
    pushFile(2, 'registry', registryAbs, `${kernelRel}/registry.md`.replace(/\\/g, '/'), 'registry.md');
    enabled = parseRegistry(readFileSync(registryAbs, 'utf8'));
    enabledSnapshot = [...enabled];
    for (const ns of enabled) {
      const manifest = loadManifest(kernelRoot, ns);
      if (manifest.missing) {
        errors.push({
          code: 'manifest.missing',
          message: `enabled plugin '${ns}' has no manifest at ${manifest.rel} (dependent '${req.workflow}')`,
          dependent: req.workflow,
          missing: ns,
          enabled: enabledSnapshot,
        });
      }
    }
  }

  // Layer 3 — manifests for workflow plugin's depends-on closure
  const { order, manifests, errors: closureErrors } = dependsOnClosure(
    kernelRoot,
    enabled,
    workflowParsed.namespace,
  );
  errors.push(...closureErrors);

  for (const ns of order) {
    const m = manifests.get(ns);
    if (!m || m.missing) continue;
    const rel = `${kernelRel}/${m.rel}`.replace(/\\/g, '/');
    pushFile(3, 'manifest', m.abs, rel, `${ns}:${ns}.plugin`);
  }

  // Model-provider invariant over the full enabled set (meta:plugins)
  const enabledManifests = enabled.map((ns) => loadManifest(kernelRoot, ns));
  const providers = enabledManifests.filter((m) => !m.missing && m.provides.includes('model'));
  if (enabled.length > 0 && providers.length !== 1) {
    errors.push({
      code: 'registry.model_provider',
      message: `exactly one enabled plugin must provide [model]; found ${providers.length} (enabled: [${enabled.join(', ')}])`,
      dependent: req.workflow,
      enabled: enabledSnapshot,
    });
  }

  // Layer 4 — all glossary + rule files in closure order
  for (const ns of order) {
    for (const g of listGlossaryAndRules(kernelRoot, ns)) {
      const rel = `${kernelRel}/${g.rel}`.replace(/\\/g, '/');
      pushFile(4, g.kind, g.abs, rel, `${ns}:*.${g.kind}`);
    }
  }

  // Layer 5 — workflow
  let workflowAbs;
  let workflowText = '';
  try {
    const w = resolveItemRef(kernelRoot, req.workflow);
    workflowAbs = w.abs;
    const rel = `${kernelRel}/${w.rel}`.replace(/\\/g, '/');
    if (!existsSync(workflowAbs)) {
      errors.push({
        code: 'workflow.missing',
        message: `workflow '${req.workflow}' not found at ${w.rel} (enabled: [${enabledSnapshot.join(', ')}])`,
        dependent: req.workflow,
        enabled: enabledSnapshot,
      });
    } else {
      pushFile(5, 'workflow', workflowAbs, rel, req.workflow);
      workflowText = readFileSync(workflowAbs, 'utf8');
      if (!workflowActions(workflowText).includes(req.action)) {
        errors.push({
          code: 'workflow.action_not_member',
          message: `action '${req.action}' is not declared by workflow '${req.workflow}'`,
          dependent: req.workflow,
          missing: req.action,
          enabled: enabledSnapshot,
        });
      }
    }
  } catch (e) {
    errors.push({
      code: e.code ?? 'workflow.unresolvable',
      message: e.message,
      dependent: req.workflow,
      enabled: enabledSnapshot,
    });
  }

  // Layer 6 — action + sibling template
  let actionAbs;
  let actionText = '';
  try {
    const a = resolveItemRef(kernelRoot, req.action);
    actionAbs = a.abs;
    const rel = `${kernelRel}/${a.rel}`.replace(/\\/g, '/');
    if (!existsSync(actionAbs)) {
      errors.push({
        code: 'action.missing',
        message: `action '${req.action}' not found at ${a.rel} (enabled: [${enabledSnapshot.join(', ')}])`,
        dependent: req.action,
        enabled: enabledSnapshot,
      });
    } else if (!enabled.includes(a.namespace)) {
      errors.push({
        code: 'action.plugin_not_enabled',
        message: `action '${req.action}' namespace '${a.namespace}' is not enabled (enabled: [${enabledSnapshot.join(', ')}])`,
        dependent: req.action,
        enabled: enabledSnapshot,
      });
    } else {
      pushFile(6, 'action', actionAbs, rel, req.action);
      actionText = readFileSync(actionAbs, 'utf8');
      const tmplAbs = siblingTemplatePath(actionAbs);
      const tmplRel = `${kernelRel}/${a.namespace}/${a.id}.template.md`.replace(/\\/g, '/');
      if (existsSync(tmplAbs)) {
        pushFile(6, 'template', tmplAbs, tmplRel, `${a.namespace}:${a.id}.template`);
      } else {
        diagnostics.push({
          code: 'template.missing',
          message: `sibling template missing for ${req.action} (optional for some actions)`,
        });
      }
    }
  } catch (e) {
    errors.push({
      code: e.code ?? 'action.unresolvable',
      message: e.message,
      dependent: req.action,
      enabled: enabledSnapshot,
    });
  }

  // Layer 7 — Context-bound standards
  if (workflowText) {
    const ctxRefs = contextRefsForAction(workflowText, req.action);
    for (const ref of ctxRefs) {
      try {
        const r = resolveItemRef(kernelRoot, ref);
        const rel = `${kernelRel}/${r.rel}`.replace(/\\/g, '/');
        if (!existsSync(r.abs)) {
          errors.push({
            code: 'context.missing',
            message: `Context-bound '${ref}' for '${req.action}' not found (enabled: [${enabledSnapshot.join(', ')}])`,
            dependent: req.action,
            missing: ref,
            enabled: enabledSnapshot,
          });
        } else {
          pushFile(7, 'context', r.abs, rel, ref);
        }
      } catch (e) {
        errors.push({
          code: e.code ?? 'context.unresolvable',
          message: `${e.message} (dependent action '${req.action}', enabled: [${enabledSnapshot.join(', ')}])`,
          dependent: req.action,
          enabled: enabledSnapshot,
        });
      }
    }
  }

  // Work packet from action reads — whole-file is the built-in delivery (P11).
  // `instructions` surface skips the packet entirely (P12).
  let packetItems = [];
  let packetDiagnostics = [];
  let reads = [];
  /** Full-manifest packetDigest before any inputId filter (CR5/F1). */
  let fullPacketDigest = null;
  /** Full packet items before inputId filter (P16 manifest envelope). */
  let fullPacketItems = [];
  if (actionText && surface !== 'instructions') {
    reads = parseReadsFromActionFence(extractActionFence(actionText));
    const packet = expandWorkPacket(scopesRoot, req.scopeId, req.track, reads);
    packetItems = packet.items;
    packetDiagnostics = packet.diagnostics;
    errors.push(...packet.errors);

    for (const item of packetItems) {
      item.selection = 'whole-file';
      item.optimized = false;
      item.anchor = 'file';
      item.inputId = inputIdForSource(item.source, item.digest, item.selection);
    }

    // Digest the full manifest before filtering so `inputs read` reports the
    // same manifestDigest/packetDigest as `inputs list`.
    if (packetItems.length > 0) {
      fullPacketItems = packetItems.map(({ abs, ...rest }) => ({
        ...rest,
        content: normalizeForOutput(rest.content ?? ''),
      }));
      fullPacketDigest = computePacketDigest(fullPacketItems);
    }

    if (req.inputId) {
      packetItems = packetItems.filter((item) => item.inputId === req.inputId);
      if (packetItems.length === 0) {
        const digestHint = fullPacketDigest
          ? ` Re-run \`inputs list\` for the current snapshot (manifestDigest: ${fullPacketDigest}).`
          : ' Re-run `inputs list` for the current snapshot.';
        errors.push({
          code: 'inputs.id_unknown',
          message: `inputId '${req.inputId}' is not in the current inputs manifest for ${req.action} ${req.scopeId}/${req.track}.${digestHint}`,
          manifestDigest: fullPacketDigest,
        });
      }
    }
  }
  diagnostics.push(...packetDiagnostics);

  if (errors.length > 0) {
    return {
      ok: false,
      request: requestView(req, kernelRoot, scopesRoot),
      files: [],
      packet: { items: [], packetDigest: fullPacketDigest },
      bundle: { text: '', entries: [] },
      closureDigest: null,
      packetDigest: fullPacketDigest,
      manifestDigest: fullPacketDigest,
      bundleDigest: null,
      tokenEstimate: null,
      diagnostics,
      errors,
      resolverVersion: RESOLVER_VERSION,
      assemblyStandard: 'meta:links.standard#Assembly',
      staticLayers: [1, 2, 3, 4, 5, 6, 7],
      runtimeLayersExcluded: [8, 9],
    };
  }

  const publicFiles = surface === 'inputs'
    ? []
    : files.map((f) => {
      const content = readFileSync(f.abs, 'utf8');
      return {
        layer: f.layer,
        role: f.role,
        path: f.rel,
        source: f.rel,
        ref: f.ref ?? null,
        anchor: 'file',
        selection: 'whole-file',
        optimized: false,
        reason: LAYER_REASON[f.layer] ?? `assembly layer ${f.layer}`,
        digest: contentDigest(content),
        content: normalizeForOutput(content),
      };
    });

  // Digests over the full static closure even when surface=inputs (staleness of governing set).
  const closureDigest = computeClosureDigest(files.map((f) => ({
    rel: f.rel,
    abs: f.abs,
    content: readFileSync(f.abs, 'utf8'),
  })));

  const publicPacketItems = surface === 'instructions'
    ? []
    : packetItems.map(({ abs, ...rest }) => ({
      ...rest,
      content: normalizeForOutput(rest.content ?? ''),
    }));
  // Prefer full-manifest digest captured before inputId filter; fall back when
  // surface is full assemble / inputs list (no filter → same as selected set).
  const packetDigest = fullPacketDigest
    ?? (publicPacketItems.length > 0 ? computePacketDigest(publicPacketItems) : null);

  const { text: bundleText, entries: bundleEntries } = renderBundle(publicFiles, publicPacketItems);
  const bundleDigest = computeBundleDigest(bundleText);
  const tokenEstimate = estimateBundleSizes(publicFiles, publicPacketItems, bundleText);
  const toc = renderToc(publicFiles, publicPacketItems);

  return {
    ok: true,
    surface,
    request: requestView(req, kernelRoot, scopesRoot),
    files: publicFiles,
    packet: {
      items: publicPacketItems,
      packetDigest,
    },
    /** Full body-bearing packet before inputId filter — CLI strips bodies for the read-time manifest. */
    manifestItems: fullPacketItems.length > 0 ? fullPacketItems : publicPacketItems,
    bundle: {
      text: bundleText,
      entries: bundleEntries,
    },
    toc,
    closureDigest,
    instructionsDigest: closureDigest,
    packetDigest,
    manifestDigest: packetDigest,
    bundleDigest,
    tokenEstimate,
    diagnostics,
    errors: [],
    resolverVersion: RESOLVER_VERSION,
    assemblyStandard: 'meta:links.standard#Assembly',
    staticLayers: [1, 2, 3, 4, 5, 6, 7],
    runtimeLayersExcluded: [8, 9],
  };
}

function normalizeForOutput(content) {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function requestView(req, kernelRoot, scopesRoot) {
  return {
    action: req.action,
    workflow: req.workflow,
    scope: req.scopeId,
    track: req.track,
    root: req.root,
    kernelRoot,
    scopesRoot,
  };
}

function fail(req, errors) {
  return {
    ok: false,
    request: {
      action: req.action,
      workflow: req.workflow,
      scope: req.scopeId,
      track: req.track,
      root: req.root,
    },
    files: [],
    packet: { items: [], packetDigest: null },
    bundle: { text: '', entries: [] },
    closureDigest: null,
    packetDigest: null,
    bundleDigest: null,
    tokenEstimate: null,
    diagnostics: [],
    errors,
    resolverVersion: RESOLVER_VERSION,
    assemblyStandard: 'meta:links.standard#Assembly',
    staticLayers: [1, 2, 3, 4, 5, 6, 7],
    runtimeLayersExcluded: [8, 9],
  };
}
