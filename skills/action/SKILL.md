---
name: pythia:action
description: Run one action of a kernel workflow for a track, or resolve a free-text request into tasks, confirm, then execute. Resolves everything from the path registry and the kernel.
---

# Skill: /pythia:action

**Purpose**: Run one kernel workflow action, or resolve free text into tasks first. No workflow knowledge and no paths are hardcoded — resolve the full static closure + work packet bundle through the reader, then execute.

## Input Formats

```
/pythia:action <free text>
/pythia:action <free text> --yes
/pythia:action <free text> [on] <scope-id>[/<track>]
/pythia:action <free text> [on] <track>
/pythia:action <action>
/pythia:action <action> <track>
/pythia:action <namespace>:<action> <track>
/pythia:action <action> <track> --scope <scope-id>
/pythia:action <action> <track> --workflow <namespace>:<id>.workflow
/pythia:action scope <scope-id>
```

`<track>` is one unit of work; `<scope-id>` is its container (`meta:scopes`). `scope` is a container action (`core:scope`).

### Trailing locator (explicit scope/track pin)

A free-text invocation may end with an optional **locator** naming an existing or intended scope and/or track — with or without a leading `on`, e.g. `on billing/refund-bug`, `billing/refund-bug`, `on billing`, `refund-bug`. Parse the tail after the free-text request:

- `<a>/<b>` — `<a>` is the scope-id, `<b>` is the track.
- Bare `<x>` — if `<x>` matches an existing scope-id under `SCOPES/`, treat as scope-only (track mints as usual, §Track slug, under this scope). Otherwise treat as track-only (scope resolves from this track per Step 4, or mints under the workflow's default `scope_suffix` with this track).
- No locator — full free-text resolve, scope and track both mint per usual rules.

When a locator gives a name, that part is **not** re-minted from the free text — use it as given (create it if it does not exist yet). A locator never changes which action/workflow the free text resolves to; it only pins where the result lands.

## Instructions for user

- `/pythia:action <natural language>` — resolve into tasks, show system view, run after confirm.
- Add `--yes` to continue automatically. Without it, an unambiguous request (workflow/entry resolves cleanly, no ambiguities) also runs without re-asking; only genuine ambiguity triggers a confirm prompt.
- `/pythia:action spike self-proof` — spike spec for track `self-proof` (bare id when unique).
- `/pythia:action core:develop.action self-proof` — one develop round (machine form; bare `develop` stays valid on the user surface when unambiguous/in-scope).

## Instructions for model

**Chat language checkpoint.** Before the first user-facing reply, determine chat language from the user message and `.pythia/config/settings.md` (Assistant Replies). Kernel and document language are English and must not override chat language.

If the first token is `scope` or an action resolves via registry (surface bare phase when unambiguous, or qualified item ref `namespace:id.kind`): set `<action>` from the invocation and run Steps 1–5 once, then stop.

Otherwise: run **Free-text resolve**, then execute only after confirm.

### Free-text resolve

1. Run Steps 1–3.
2. Strip a trailing locator if present (§Trailing locator). Split the remaining input into subjects — one intent per task; track slug per `meta:scopes` §Track slug, except a part pinned by the locator, which is used as given, never re-minted.
3. For each subject: pick a workflow from **enabled plugins'** workflows only (via the reader / registry, never a filesystem scan). Read `entry` — scalar → that action; list → one member from chat context. Reusing a track: `<action>` from chat context and scope artifacts. Run Step 4 (locator's scope/track, when given, short-circuits Step 4's own resolution/minting for that part). Record workflow, track, scope, chosen entry action.
4. Print System view (workflow, track, scope, entry action, ambiguities).
5. **Confirm gate** — `--yes` / no ambiguities → continue; else AskUserQuestion. Until the gate passes, write nothing: no scope, no track, no artifact edits anywhere. A vague target (no locator and no single obvious referent among open scopes) is an ambiguity — resolving it by picking whatever plausible files exist on disk is never allowed; ask instead.
6. After confirm, for each task: run Steps 1–5 for its entry action — identical to an explicit invocation. All writes stay inside the resolved scope's zone under the active `SCOPES` root; any path outside it — including other sessions' homes and historical artifacts — is out of surface regardless of how well it matches the request.

### Step 1 — resolve identity (skill-owned)

Read `paths.md` only to locate the project root / zones if needed. Resolve canonical workflow and action identity **here** (surface bare phase → `namespace:id.kind` when unambiguous; free-text picks among enabled workflows). Resolve `<scope-id>` and `<track>` (invocation, locator, or mint per `meta:scopes`). Do **not** hand-pick glossary, rules, cards, or standards.

If `<action>` is `scope`: argument is `<scope-id>`; skip the reader and go to Step 5.

### Step 2 — load governing instructions + dynamic inputs (reader)

Call the materialized runtime CLI directly with the canonical refs from Step 1 (clean stdout — do not use `npm run` as the agent transport). Use the staged recipe — not combined `assemble`:

```bash
node .pythia/runtime/kernel-assemble.js instructions <namespace:id.action> \
  --workflow <namespace:id.workflow>
node .pythia/runtime/kernel-assemble.js inputs list <namespace:id.action> <scope-id>/<track> \
  --workflow <namespace:id.workflow>
# then, for each inputId the action behavior needs (whole-file or one section):
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> <scope-id>/<track> \
  --workflow <namespace:id.workflow>
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> <scope-id>/<track> \
  --workflow <namespace:id.workflow> --section <query> [--section <query> …]
node .pythia/runtime/kernel-assemble.js inputs read <input-id> <namespace:id.action> <scope-id>/<track> \
  --workflow <namespace:id.workflow> --headings
```

1. Run `instructions` once; place its full stdout in working context; record `instructionsDigest` / `closureDigest`.
2. Run `inputs list` (JSON manifest, no bodies; each entry carries a compact `metadata` map from the artifact's `## Metadata` or `null`, plus an ordered body-free `headings[]` index with level/text/anchor/parent). Choose section queries from manifest headings — never trust `metadata.round` as a round locator when a `Round D{N}` heading exists in the index. Load only exact `inputId`s via `inputs read` — never infer a path, reopen a source from disk, or substitute a combined `assemble` for a manifest item. After the list, prefer section-first reads when the already-loaded action behavior names a section or latest artifact state; use whole-file only when that behavior needs the whole artifact. When the manifest is unavailable but an exact current id is known, call `inputs read <inputId> … --headings` before a section read. Request all known independent sections of one input in one call (`--section … --section …`). Reads of different listed ids may run concurrently only after their queries are already known and before any artifact write; all successful reads must report the same `manifestDigest`. Every successful body-bearing `inputs read` returns that input's `## Metadata` as an envelope (`artifactMetadata` / `kind=metadata` frame) before body frames — not as an implicit `--section`, not in `selections[]`. `--headings` returns metadata + the same index as the manifest item with no body; it cannot combine with `--section`. Each `--section <query>` is a case-insensitive contains-match; exactly one match per query succeeds, zero or multiple matches or a duplicate query fail the entire command closed. A stale/unknown id fails closed with empty stdout; stderr names `inputs.id_unknown`, tells you to re-run `inputs list`, and includes the current `manifestDigest` when available.
3. Do **not** pass `--format json` on the primary `instructions` / `inputs read` text path. Do not pipe/truncate reader stdout or write a local frame parser. When `SCOPES:` was injected, pass `--scopes <path>`.
4. On non-zero exit: stdout is empty and diagnostics are on stderr only — inspect stderr/exit before any preview. Combined `assemble` remains compatibility-only (instructions + full inputs), not the skill normal path. If using npm for JSON convenience, prefer `npm --prefix .pythia run --silent …`.
5. Evidence: when a session exists, record `instructionsDigest`, `manifestDigest` / `packetDigest`, and every consumed `inputId`+digest in Progress; otherwise record the same fields in action/chat evidence. An ephemeral `/tmp` path may support a diagnostic probe only — never as execution evidence or a source to parse.

### Step 3 — consume reader output (do not reopen static paths)

1. Governing rules/workflow/action/template/standards come only from `instructions` stdout.
2. Dynamic track materials come only from `inputs read` for listed `inputId`s.
3. Do **not** reopen any static closure path. Re-reading those paths is a contract violation.
4. When a session exists (Step 5), record `instructionsDigest`, `manifestDigest` / `packetDigest`, and every consumed `inputId`+digest in Progress/evidence — not a raw combined bundle or `/tmp` path.
5. Runtime layers — Sessions (8) and bound Blocks (9) — apply during execution per the workflow and `core:sessions` / `meta:blocks`, not via the reader.

### Step 4 — resolve workflow, track, and scope

If `<action>` is `scope`: argument is `<scope-id>`; skip to Step 5.

Otherwise confirm the Step 1 identity against scope artifacts (reuse vs mint) per `meta:scopes` §Opening a Scope. Action resolution on the user surface may stay bare when unambiguous; machine calls and the reader always use qualified refs.

### Step 5 — run only this one <action>

Session lifecycle: after workflow/action resolution, read workflow `## Sessions`. If the current action has `mode: required`, mint `.pythia/.sessions/<YYMMDD-HHMMSS-<workflow>-<action>[-<short>]>/`, write `session.md` per `core:sessions`, update `## Progress` after meaningful steps (include `instructionsDigest` / `manifestDigest` / consumed input digests when available), and mark `## Result` `done` or `failed` before returning. If `SCOPES:` was injected, record it as `scope_base`; do not pass a parent session id to subagents.

1. Use dynamic materials already loaded via `inputs read` (skip missing optionals already reported as diagnostics).
2. Do the action's work.
3. Write `writes` from sibling template per `output_mode` in `meta:artifacts`.
4. Gate: run `Checks`, record verdict in `Metadata`.
5. Unless `scope`: update `scope.md` `## Tracks` or run `scope`.
6. Print `next`. Stop — exactly one action per turn, in every mode.
