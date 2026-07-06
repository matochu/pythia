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
/pythia:action <action> <track> --scope <scope-id>
/pythia:action <action> <track> --lifecycle <id>
/pythia:action scope <scope-id>
```

`<track>` is one unit of work; `<scope-id>` is its container (`KERNEL/rules/scopes.md`). `scope` is a container action (`KERNEL/actions/scope/action.md`).

## Instructions for user

- `/pythia:action <natural language>` — resolve into tasks, show system view, run after confirm.
- Add `--yes` or a phrase like `without confirmation` or `no confirmation` to continue automatically when there are no ambiguities.
- `/pythia:action spike self-proof` — spike spec for track `self-proof`.
- `/pythia:action develop self-proof` — one develop round.

## Instructions for model

If the first token is `scope` or `KERNEL/actions/<token>/` exists: set `<action>` from the invocation and run Steps 1–5 once, then stop.

Otherwise: run **Free-text resolve**, then execute only after confirm.

### Free-text resolve

1. Run Steps 1–3.
2. Split the input into subjects — one intent per task; track slug per `KERNEL/rules/scopes.md` §Track slug.
3. For each subject: pick a lifecycle from `KERNEL/lifecycles/`; read its `lifecycle.md` `entry` — scalar → that `<action>`; list → one member from chat context and request intent. Reusing a track: `<action>` from chat context and scope artifacts among that lifecycle's `actions`. Not sure → record ambiguity and ask. Run Step 4 with the chosen `<action>` and `<track>` = subject slug. Record lifecycle, track, scope new/reuse, chosen action, and the action chain to `done` from `## Loops` and action `next`.
4. Print:

```
Request: "<original>"

System view:
  Task N — <subject>
    lifecycle: <id>   track: <slug> (new|reuse)   scope: new(<scope-id>)|reuse(<scope-id>)
    actions: <chosen-entry> → … → done
  Ambiguities: <list or —>
```

5. **Confirm gate** — if the invocation includes `--yes` or wording like `without confirmation` / `no confirmation`, and `Ambiguities: —`, continue as confirmed after printing the System view. If there are ambiguities, ask. Otherwise **AskUserQuestion** — confirm, change, or cancel. On cancel: stop. Do not write artifacts before confirm or valid pre-confirmation.
6. After confirm, for each task: run Steps 1–5 starting from the **chosen entry action** (not the raw `entry` field when it is a list); follow `next` until `done`; then the next task. Do not save the system view.

### Step 1 — bootstrap from the path registry

Read `paths.md`. Resolve `KERNEL` (zone `Kernel`) and `SCOPES` (zone `Scopes`). No literal paths.

### Step 2 — read the kernel

Load for the current `<action>`:

- Lifecycle: `KERNEL/lifecycles/<id>/lifecycle.md` — skip for `scope`.
- Action card: `KERNEL/actions/<action>/action.md`.
- Template: `KERNEL/actions/<action>/template.md`.
- `KERNEL/glossary/`, `KERNEL/rules/`.

### Step 3 — load vocabulary and rules

1. `KERNEL/glossary/`
2. Lifecycle `## Glossary` — skip for `scope`
3. Action `## Glossary`
4. `## Context` rows for this `<action>` per `KERNEL/rules/context.md`

Then read all `KERNEL/rules/`.

### Step 4 — resolve lifecycle, track, and scope

If `<action>` is `scope`: argument is `<scope-id>`; skip to Step 5.

Otherwise:

- Lifecycle: `--lifecycle`, free-text inference, or the only folder under `KERNEL/lifecycles/`.
- `<track>`: invocation, subject slug, or chat context.
- Scope dir — never from `<track>`:
  1. `--scope <scope-id>` → `SCOPES/<scope-id>/`
  2. Else search `SCOPES/` for existing artifacts for this track; one match → use it
  3. Else on entry action: open scope per `KERNEL/rules/scopes.md` §Opening a Scope
  4. Else or ambiguous: ask

### Step 5 — run the action

Process-block bindings from lifecycle `## Blocks` per `KERNEL/rules/blocks.md` and `KERNEL/blocks/runs/block.md`: `open` before 5.1, `capture` after 5.3, `close` after 5.6.

1. Load `reads` artifacts; skip missing.
2. Do the action's work.
3. Write `writes` from `template.md` per `output_mode` in kernel rules.
4. Gate: run `Checks`, record verdict in `Metadata`.
5. Unless `scope`: update `scope.md` `## Tracks` or run `scope`.
6. Print `next`. Explicit invocation: stop. Free-text after confirm: continue per Free-text resolve step 6.
