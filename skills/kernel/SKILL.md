---
name: pythia:kernel
description: Manage kernel items via the meta lifecycle, or resolve a free-text request into operations, confirm, then execute. Delegates to kernel actions and process-block hooks only.
---

# Skill: /pythia:kernel

**Purpose**: Harness for kernel mutations and invariant checks on `scope_id: kernel-meta`, or resolve free text into operations first. No paths or track slugs are hardcoded — read the path registry and the kernel.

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

- `/pythia:kernel <natural language>` — resolve into operations, show system view, run after confirm.
- `/pythia:kernel check all` — full invariant sweep on track `check-all`.
- `/pythia:kernel add action demo` — add a kernel item through develop and meta-check.

## Instructions for model

If the invocation is an explicit subcommand — first token `check`, `add`, `edit`, `copy`, or `remove` (including `remove track …`) — set `<subcommand>` from the invocation and run Steps 1–5 once, then stop.

Otherwise: run **Free-text resolve**, then execute only after confirm.

### Free-text resolve

1. Run Steps 1–3.
2. Split the input into subjects — one kernel operation per task.
3. For each subject, run Step 4 — map to `<subcommand>` and args; track slug per `KERNEL/lifecycles/meta/items.md` §Derived Conventions. Record operation, track, and flow (`check` → meta-check → done; mutations → develop ↔ meta-check → done).
4. Print:

```
Request: "<original>"

System view:
  Task N — <subject>
    operation: <subcommand> …   track: <slug> (new|reuse)
    flow: <develop → meta-check → done | meta-check → done>
  Ambiguities: <list or —>
```

5. **AskUserQuestion** — confirm, change, or cancel. On cancel: stop. Do not write artifacts before confirm.
6. After confirm, for each task: run Steps 1–5; on mutations, repeat develop ↔ meta-check until `pass` or `escalate`; then the next task. Do not save the system view.

### Step 1 — bootstrap from the path registry

Read `paths.md`. Resolve `KERNEL` (zone `Kernel`) and `SCOPES` (zone `Scopes`). Hold `SCOPES/kernel-meta/` and `activeRunId` for the run.

### Step 2 — read the kernel

Load for the meta lifecycle:

- `KERNEL/lifecycles/meta/lifecycle.md`
- `KERNEL/actions/develop/action.md`, `KERNEL/actions/meta-check/action.md`
- `KERNEL/glossary/`, `KERNEL/rules/`

### Step 3 — load vocabulary and rules

1. `KERNEL/glossary/`
2. Meta lifecycle `## Glossary`
3. Develop and meta-check `## Glossary`
4. `## Context` rows per `KERNEL/rules/context.md` — `KERNEL/lifecycles/meta/items.md`, `KERNEL/lifecycles/meta/links.md`
5. All `KERNEL/rules/`
6. Every `KERNEL/blocks/*/block.md`

### Step 4 — resolve subcommand and track

- `check [<path>|all]` — meta-check with `--lifecycle meta`; track slug per `items.md` §Derived Conventions.
- `remove track <scope-id> <track-id>` — no develop loop.
- `add` / `edit` / `copy` / `remove` — develop task from the invocation; track slug from meta-check Behavior and `items.md`, not from this skill.

### Step 5 — run

If `remove track`: run per `KERNEL/rules/scopes.md` §Remove track; stop unless the user asked to continue.

Otherwise run hooks per meta lifecycle `## Blocks`, `KERNEL/rules/blocks.md`, and `KERNEL/blocks/runs/block.md`:

**`check`**: `open` → meta-check delegate → `capture` → `close`.

**`add` / `edit` / `copy` / `remove`**:

1. `open` → develop delegate → `capture` → fresh subagent meta-check → `capture` → `close`.
2. One develop round per apply lap; `remove` may plan first (`### Evidence` inventory), then apply after **AskUserQuestion**.
3. Mutation author never runs meta-check on their own work.
4. On `pass`: `close`. On `fail`: another develop lap until `pass` or lifecycle `escalate`.

Explicit invocation: stop. Free-text after confirm: continue per Free-text resolve step 6.

Do not sync installed skill surfaces or load meta domain files into another lifecycle's execution.
