---
name: pythia:action
description: Run one action of a kernel workflow for a track, or resolve a free-text request into tasks, confirm, then execute. Resolves everything from the path registry and the kernel.
---

# Skill: /pythia:action

**Purpose**: Run one kernel workflow action, or resolve free text into tasks first. No workflow knowledge and no paths are hardcoded — read the path registry and the kernel.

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

If the first token is `scope` or an action resolves via registry (surface bare phase when unambiguous, or qualified item ref `namespace:id.kind`): set `<action>` from the invocation and run Steps 1–5 once, then stop.

Otherwise: run **Free-text resolve**, then execute only after confirm.

### Free-text resolve

1. Run Steps 1–3.
2. Strip a trailing locator if present (§Trailing locator). Split the remaining input into subjects — one intent per task; track slug per `meta:scopes` §Track slug, except a part pinned by the locator, which is used as given, never re-minted.
3. For each subject: pick a workflow from **enabled plugins'** `*.workflow.md` only (registry closure, never a filesystem scan). Read `entry` — scalar → that action; list → one member from chat context. Reusing a track: `<action>` from chat context and scope artifacts. Run Step 4 (locator's scope/track, when given, short-circuits Step 4's own resolution/minting for that part). Record workflow, track, scope, chosen entry action.
4. Print System view (workflow, track, scope, entry action, ambiguities).
5. **Confirm gate** — `--yes` / no ambiguities → continue; else AskUserQuestion. Until the gate passes, write nothing: no scope, no track, no artifact edits anywhere. A vague target (no locator and no single obvious referent among open scopes) is an ambiguity — resolving it by picking whatever plausible files exist on disk is never allowed; ask instead.
6. After confirm, for each task: run Steps 1–5 for its entry action — identical to an explicit invocation. All writes stay inside the resolved scope's zone under the active `SCOPES` root; any path outside it — including other sessions' homes and historical artifacts — is out of surface regardless of how well it matches the request.

### Step 1 — bootstrap from the path registry

Read `paths.md`. Resolve `KERNEL` (zone `Kernel`) and `SCOPES` (zone `Scopes`). Read `KERNEL/registry.md` for enabled plugins.

### Step 2 — read the kernel (plugin closure)

Per `meta:links` §Assembly:

1. `registry.md` → enabled manifests → transitive `depends-on` closure.
2. All `*.glossary.md` and `*.rule.md` in the closure.
3. Workflow: `KERNEL/<ns>/<id>.workflow.md` for the resolved workflow.
4. Action card: `KERNEL/<ns>/<id>.action.md` + sibling `<ns>/<id>.template.md`.
5. Context-bound standards for this action.

Skip workflow load for `scope` container action.

### Step 3 — load vocabulary and rules

1. Closure glossaries and rules (Step 2 layer 2).
2. Workflow `## Glossary` — skip for `scope`.
3. Action `## Glossary`.
4. `## Context` rows for this action per `meta:context`.

### Step 4 — resolve workflow, track, and scope

If `<action>` is `scope`: argument is `<scope-id>`; skip to Step 5.

Otherwise:

- Workflow: `--workflow`, free-text inference from enabled plugins, or ask.
- `<track>`: invocation, subject slug, or chat context.
- Action resolution: surface bare phase when unambiguous/in-scope; otherwise qualified item ref `namespace:id.kind` (`core:develop.action`).
- Scope dir per `meta:scopes` §Opening a Scope.

### Step 5 — run only this one <action>

Session lifecycle: after workflow/action resolution, read workflow `## Sessions`. If the current action has `mode: required`, mint `.pythia/.sessions/<YYMMDD-HHMMSS-<workflow>-<action>[-<short>]>/`, write `session.md` per `core:sessions`, update `## Progress` after meaningful steps, and mark `## Result` `done` or `failed` before returning. If `SCOPES:` was injected, record it as `scope_base`; do not pass a parent session id to subagents.

1. Load `reads` artifacts; skip missing.
2. Do the action's work.
3. Write `writes` from sibling template per `output_mode` in `meta:artifacts`.
4. Gate: run `Checks`, record verdict in `Metadata`.
5. Unless `scope`: update `scope.md` `## Tracks` or run `scope`.
6. Print `next`. Stop — exactly one action per turn, in every mode.
