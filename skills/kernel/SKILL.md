---
name: pythia:kernel
description: Manage kernel items via the meta workflow, or resolve a free-text request into operations, confirm, then execute. Delegates to kernel actions and session lifecycle only.
---

# Skill: /pythia:kernel

**Purpose**: Harness for kernel mutations and invariant checks on `scope_id: kernel-meta`, or resolve free text into operations first. Resolves via the assembly reader's full bundle and session lifecycle only.

## Input Formats

```
/pythia:kernel <free text>
/pythia:kernel check [<path>|all]
/pythia:kernel add <kind> <id>
/pythia:kernel edit <kind> <id>
/pythia:kernel remove <kind> <id>
/pythia:kernel remove track <scope-id> <track-id>
/pythia:kernel copy <kind> <src> <dst>
```

## Instructions for user

- `/pythia:kernel check all` — full invariant sweep on track `check-all`.
- `/pythia:kernel add action demo` — add a kernel item through develop and meta-check.

## Instructions for model

**Chat language checkpoint.** Before the first user-facing reply, determine chat language from the user message and `.pythia/config/settings.md` (Assistant Replies). Kernel and document language are English and must not override chat language.

If explicit subcommand (`check`, `add`, `edit`, `copy`, `remove`): run Steps 1–5 once, then stop.

Otherwise: **Free-text resolve** → confirm → execute.

### Step 1 — resolve identity (skill-owned)

Read `paths.md` only as needed to locate the project. Hold `SCOPES/kernel-meta/`. Canonical workflow is `meta:meta.workflow`. Choose the entry action from the subcommand (`core:develop.action` for mutations, `meta:meta-check.action` for `check`). Track slugs per `meta:items` §Derived Conventions. Do **not** hand-pick glossary, rules, cards, or standards.

### Step 2 — assemble full context bundle (reader)

```bash
node .pythia/runtime/kernel-assemble.js instructions <namespace:id.action> \
  --workflow meta:meta.workflow
node .pythia/runtime/kernel-assemble.js inputs list <namespace:id.action> kernel-meta/<track> \
  --workflow meta:meta.workflow
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> kernel-meta/<track> \
  --workflow meta:meta.workflow
# section-scoped read (one or more headings):
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> kernel-meta/<track> \
  --workflow meta:meta.workflow --section <query> [--section <query> …]
# heading index for one known input (no body):
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> kernel-meta/<track> \
  --workflow meta:meta.workflow --headings
```

Staged recipe: `instructions` once (full governing text), then `inputs list` / `inputs read` for declared dynamic material only — choose reads adaptively from action behavior; prefer section-first when behavior already names sections; optional items need not all be read, but every dynamic body still comes through an exact listed id. `inputs list` exposes compact `metadata` per input (or `null`) and ordered body-free `headings[]` per input. Choose section queries from manifest headings — never use `metadata.round` as a round locator when a matching `Round D{N}` heading exists. Every successful body-bearing `inputs read` returns that file's `## Metadata` as an envelope before body frames (`artifactMetadata` / `kind=metadata`), plus the compact body-free manifest. `inputs read --headings` returns metadata + the same heading index as the manifest item with no body; it cannot combine with `--section`. When sections are needed, pass one or more `--section <query>` (case-insensitive contains-match; exactly one match per query succeeds, otherwise fail closed). Request all already-justified independent sections in one call; concurrent reads of different listed ids are allowed only after queries are known and before any write, and must share one `manifestDigest`. A stale id fails closed with empty stdout and stderr that names `inputs.id_unknown`, says to re-run `inputs list`, and includes the current `manifestDigest`. Do **not** use combined `assemble` as the normal path. Do not pass `--format json` on the primary text path. Do not extract `bundle.text` from JSON. Do not reopen static paths, or pipe/parse frames locally. When `SCOPES:` was injected, pass `--scopes <path>`. On non-zero exit: stdout is empty and diagnostics are on stderr only. Direct runtime invocation is canonical; if using npm for JSON, add `--silent`. Record `instructionsDigest`, `manifestDigest`, and consumed `inputId`+digest in session Progress (required for this workflow); ephemeral `/tmp` paths are diagnostic-only, never evidence.

### Step 3 — consume the returned bundle (do not reopen static paths)

1. Place `instructions` stdout and each needed `inputs read` body in working context.
2. Do **not** reopen static closure paths (rules, standards, cards, templates).
3. Record `instructionsDigest`, `manifestDigest` / `packetDigest`, and consumed input id/digests in session Progress/evidence (sessions are required for this workflow).
4. Apply runtime Sessions (8) and Blocks (9) during execution — not via the reader.

### Step 4 — resolve subcommand and track

Track slugs per `meta:items` §Derived Conventions. Confirm action choice from Step 1.

### Step 5 — run

`remove track`: per `meta:scopes` §Remove track.

Otherwise use `meta:meta.workflow` `## Sessions` and `core:sessions`:

**`check`**: open session → meta-check delegate → progress update → finalize session.

**Mutations**: open session → develop → progress update → fresh subagent meta-check → progress update → finalize session. Mutation author never runs meta-check on own work.

Explicit invocation: stop.
