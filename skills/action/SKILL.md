---
name: pythia:action
description: Run one action of a kernel lifecycle for a track, or resolve a free-text request into tasks, confirm, then execute. Resolves everything from the path registry and the kernel.
---

# Skill: /pythia:action

**Purpose**: Run one kernel lifecycle action, or resolve free text into tasks first. No lifecycle knowledge and no paths are hardcoded — read the path registry and the kernel.

## Input Formats

```
/pythia:action <free text>
/pythia:action <free text> --yes
/pythia:action <action>
/pythia:action <action> <track>
/pythia:action <namespace>:<action> <track>
/pythia:action <action> <track> --scope <scope-id>
/pythia:action <action> <track> --lifecycle <namespace>:<id>
/pythia:action scope <scope-id>
```

`<track>` is one unit of work; `<scope-id>` is its container (`meta:scopes`). `scope` is a container action (`core:scope`).

## Instructions for user

- `/pythia:action <natural language>` — resolve into tasks, show system view, run after confirm.
- Add `--yes` or a phrase like `without confirmation` or `no confirmation` to continue automatically when there are no ambiguities.
- `/pythia:action spike self-proof` — spike spec for track `self-proof` (bare id when unique).
- `/pythia:action core:develop self-proof` — one develop round (namespaced when ambiguous).

## Instructions for model

If the first token is `scope` or an action resolves via registry (bare id unique across enabled plugins, or `namespace:id`): set `<action>` from the invocation and run Steps 1–5 once, then stop.

Otherwise: run **Free-text resolve**, then execute only after confirm.

### Free-text resolve

1. Run Steps 1–3.
2. Split the input into subjects — one intent per task; track slug per `meta:scopes` §Track slug.
3. For each subject: pick a lifecycle from **enabled plugins'** `*.lifecycle.md` only (registry closure, never a filesystem scan). Read `entry` — scalar → that action; list → one member from chat context. Reusing a track: `<action>` from chat context and scope artifacts. Run Step 4. Record lifecycle, track, scope, chosen action, action chain to `done`.
4. Print System view (lifecycle, track, scope, actions, ambiguities).
5. **Confirm gate** — `--yes` / no ambiguities → continue; else AskUserQuestion.
6. After confirm, for each task: run Steps 1–5 from chosen entry action; follow `next` until `done`.

### Step 1 — bootstrap from the path registry

Read `paths.md`. Resolve `KERNEL` (zone `Kernel`) and `SCOPES` (zone `Scopes`). Read `KERNEL/registry.md` for enabled plugins.

### Step 2 — read the kernel (plugin closure)

Per `meta:links` §Assembly:

1. `registry.md` → enabled manifests → transitive `depends-on` closure.
2. All `*.glossary.md` and `*.rule.md` in the closure.
3. Lifecycle: `KERNEL/<ns>/<id>.lifecycle.md` for the resolved lifecycle.
4. Action card: `KERNEL/<ns>/<id>.action.md` + sibling `<ns>/<id>.template.md`.
5. Context-bound standards for this action.

Skip lifecycle load for `scope` container action.

### Step 3 — load vocabulary and rules

1. Closure glossaries and rules (Step 2 layer 2).
2. Lifecycle `## Glossary` — skip for `scope`.
3. Action `## Glossary`.
4. `## Context` rows for this action per `meta:context`.

### Step 4 — resolve lifecycle, track, and scope

If `<action>` is `scope`: argument is `<scope-id>`; skip to Step 5.

Otherwise:

- Lifecycle: `--lifecycle`, free-text inference from enabled plugins, or ask.
- `<track>`: invocation, subject slug, or chat context.
- Action resolution: bare id when unique across enabled plugins; else `namespace:id` (`core:develop`).
- Scope dir per `meta:scopes` §Opening a Scope.

### Step 5 — run the action

Process-block bindings from lifecycle `## Blocks` per `meta:blocks` and `core:runs`: `open` before 5.1, `capture` after 5.3, `close` after 5.6.

1. Load `reads` artifacts; skip missing.
2. Do the action's work.
3. Write `writes` from sibling template per `output_mode` in `meta:artifacts`.
4. Gate: run `Checks`, record verdict in `Metadata`.
5. Unless `scope`: update `scope.md` `## Tracks` or run `scope`.
6. Print `next`. Explicit invocation: stop.
