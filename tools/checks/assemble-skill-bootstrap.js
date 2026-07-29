#!/usr/bin/env node
/**
 * Static check: /pythia:action and /pythia:kernel bootstrap through staged
 * instructions → inputs list → inputs read (P12). Combined assemble is
 * compatibility-only, not the skill normal path.
 *
 * Usage: node tools/checks/assemble-skill-bootstrap.js [skills/...]
 * Exit: 0 = ok, 1 = violations, 2 = usage/io
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const DEFAULT_SOURCES = [
  'skills/action/SKILL.md',
  'skills/kernel/SKILL.md',
];

const MIRROR_PREFIXES = [
  '.claude/skills',
  '.agents/skills',
];

const LAYER_ENUMERATION = [
  /paths\.md\s*→\s*KERNEL/i,
  /registry\.md\s*→\s*enabled/i,
  /depends-on\s+closure/i,
  /\*\.glossary\.md\s*\+\s*all\s*\*\.rule\.md/i,
  /Context-bound standards for this action/i,
  /transitive `depends-on` closure/i,
];

function checkSkill(file, errors) {
  if (!existsSync(file)) {
    errors.push(`${file}:0: [io.missing_file] File not found`);
    return;
  }
  const text = readFileSync(file, 'utf8');
  const rel = file.startsWith(repoRoot) ? file.slice(repoRoot.length + 1) : file;

  if (!/node \.pythia\/runtime\/kernel-assemble\.js instructions/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_runtime_instructions] Skill does not invoke node .pythia/runtime/kernel-assemble.js instructions`);
  }
  if (!/node \.pythia\/runtime\/kernel-assemble\.js inputs list/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_runtime_inputs_list] Skill does not invoke inputs list`);
  }
  if (!/node \.pythia\/runtime\/kernel-assemble\.js inputs read/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_runtime_inputs_read] Skill does not invoke inputs read`);
  }

  // Primary bash recipe must not call combined assemble.
  const primaryBlock = text.match(/```bash\n([\s\S]*?)```/);
  if (primaryBlock && /kernel-assemble\.js assemble\b/.test(primaryBlock[1])) {
    errors.push(`${rel}:0: [bootstrap.assemble_primary] Skill primary recipe still calls combined assemble`);
  }
  if (primaryBlock && /npm --prefix \.pythia run(?: --silent)? assemble/.test(primaryBlock[1])) {
    errors.push(`${rel}:0: [bootstrap.npm_primary] Skill primary recipe uses npm assemble`);
  }
  if (primaryBlock && /--format json/.test(primaryBlock[1])) {
    errors.push(`${rel}:0: [bootstrap.json_primary] Skill primary recipe requests --format json`);
  }

  if (/extract `?bundle\.text`? from JSON|from JSON.*extract.*bundle\.text|bundle\.text` from JSON/i.test(text)
      && !/do \*\*not\*\* extract|do not extract/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.bundle_text_extract] Skill still extracts bundle.text from JSON`);
  }

  if (!/--workflow/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_workflow_arg] Skill does not pass --workflow to the reader`);
  }

  if (!/instructionsDigest|closureDigest/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_instructions_digest] Skill does not record instructions/closure digest`);
  }
  if (!/manifestDigest|packetDigest|inputId/.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_inputs_provenance] Skill does not record input manifest / inputId provenance`);
  }

  if (!/compatibility|compat/.test(text) && /assemble/.test(text)) {
    // Mentions of assemble must frame it as compatibility-only when present.
  }
  if (/kernel-assemble\.js assemble/.test(text) && !/compatibility|compat/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.assemble_unframed] Skill mentions assemble without marking it compatibility-only`);
  }

  if (!/staged|instructions.*inputs|inputs list/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_staged_recipe] Skill does not describe the staged instructions/inputs recipe`);
  }

  const hasAction = /namespace:id\.action|<qualified-action>|<action>|canonical.*action/i.test(text);
  const hasScopeTrack = /scope\/track|<scope>\/<track>|scope_id.*track|kernel-meta\/<track>|<scope-id>\/<track>/i.test(text);
  if (!hasAction) {
    errors.push(`${rel}:0: [bootstrap.missing_action_arg] Skill does not pass a canonical action ref to the reader`);
  }
  if (!hasScopeTrack) {
    errors.push(`${rel}:0: [bootstrap.missing_scope_track] Skill does not pass scope/track to inputs`);
  }

  if (!/settings\.md/.test(text) || !/chat language|Reply language|Assistant Replies/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_chat_language] Skill does not checkpoint chat language via settings.md`);
  }
  if (!/adaptiv|need not read every|optional.*need not|choose reads incrementally/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.missing_adaptive_reads] Skill does not allow adaptive optional inputs reads`);
  }

  for (const re of LAYER_ENUMERATION) {
    if (re.test(text)) {
      errors.push(`${rel}:0: [bootstrap.layer_enumeration] Skill still enumerates assembly layers (${re})`);
    }
  }

  if (/Load every path in `files`/i.test(text) || /load every path in files/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.static_reopen] Skill still instructs file-by-file static reload`);
  }
  if (/pipe\/truncate|local frame parser|Python delimiter/i.test(text) && !/Never|never|Do \*\*not\*\*|do not/i.test(text)) {
    errors.push(`${rel}:0: [bootstrap.local_parser] Skill appears to endorse local pipe/frame parsing`);
  }
}

function mirrorPaths(sourceRel) {
  const rest = sourceRel.replace(/^skills\//, '');
  return MIRROR_PREFIXES.map((p) => join(repoRoot, p, rest));
}

function checkMirrorParity(sourceRel, errors) {
  const sourceAbs = join(repoRoot, sourceRel);
  if (!existsSync(sourceAbs)) return;
  const sourceText = readFileSync(sourceAbs, 'utf8');
  for (const mirror of mirrorPaths(sourceRel)) {
    if (!existsSync(mirror)) {
      errors.push(`${sourceRel}:0: [bootstrap.mirror_missing] Generated mirror missing: ${mirror.slice(repoRoot.length + 1)}`);
      continue;
    }
    const mirrorText = readFileSync(mirror, 'utf8');
    if (mirrorText !== sourceText) {
      errors.push(`${sourceRel}:0: [bootstrap.mirror_stale] Mirror differs from source: ${mirror.slice(repoRoot.length + 1)}`);
    }
  }
}

const argv = process.argv.slice(2);
const sources = argv.length > 0 ? argv : DEFAULT_SOURCES;
const errors = [];
for (const rel of sources) {
  const abs = resolve(repoRoot, rel);
  checkSkill(abs, errors);
  if (DEFAULT_SOURCES.includes(rel) || rel.startsWith('skills/')) {
    checkMirrorParity(rel.startsWith('skills/') ? rel : rel.replace(/^\.\//, ''), errors);
  }
}
for (const e of errors) console.error(e);
if (errors.length > 0) {
  console.error(`assemble-skill-bootstrap: ${errors.length} error(s)`);
  process.exit(1);
}
process.exit(0);
