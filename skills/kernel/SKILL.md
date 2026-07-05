---
name: pythia:kernel
description: Manage kernel items via the meta lifecycle's develop/meta-check loop; this skill only delegates and executes hooks.
---

# Skill: /pythia:kernel

**Purpose**: Thin harness for kernel item management. Delegates to `develop`/`meta-check` on a minted track in `scope_id: kernel-meta`; executes process-block hooks per the lifecycle's `## Blocks` bindings. No check/mutation semantics here — see `KERNEL/lifecycles/meta/items.md` and `links.md`.

**Hook map** (per `KERNEL/rules/blocks.md` §Hook Executor):

- `add`/`edit`/`remove`/`copy`: `open` → develop delegate → `capture` → meta-check subagent → `capture` → `close` (develop binding).
- `check all`: `open` → meta-check delegate → `capture` → `close` (meta-check binding).
- `check <path>`: meta-check delegate only (no hooks).

## Input Formats

```
/pythia:kernel check [<path>|all]
/pythia:kernel add <kind> <id>
/pythia:kernel edit <kind> <id>
/pythia:kernel remove <kind> <id>
/pythia:kernel copy <kind> <src> <dst>
```

## Instructions for user

- `/pythia:kernel check all` — full invariant sweep as a new check track; findings in `SCOPES/kernel-meta/report/check-<slug>.meta-check.md`.
- `/pythia:kernel add action demo` — develop D-round, fresh subagent meta-check gate, close on pass.
- `/pythia:kernel remove action demo` — plan-only develop round first; you confirm before any file is deleted.

## Instructions for model

Mint a track slug from the request (mutations: goal-derived slug; `check all`: `check-<date-or-purpose>`). Hold `{track}`, `activeRunId`, and `SCOPES/kernel-meta/` for the task.

### `check`

Resolve and run `KERNEL/actions/meta-check/action.md` Behavior for `{track}` **--lifecycle meta**, with hooks per the hook map above.

### `add` / `edit` / `copy` / `remove`

1. Pass the mutation as the develop round's task (e.g. "add action demo", "remove action demo"). One develop round per apply lap; `remove` may use two develop rounds (plan-only with edge inventory in `### Evidence`, then apply after confirmation).
2. Before applying a destructive `remove`, show the D-round inventory in chat and **AskUserQuestion**; skip apply and meta-check if rejected.
3. After each develop write: `capture`. Auto-spawn a **fresh subagent** for meta-check; `capture` after C-round. Mutation author never gates their own work.
4. On `pass`: `close`. On `fail`: another develop round on the same run until `pass` or lifecycle `escalate`.

## Boundaries

This skill does not run lifecycle actions other than delegating to `meta`'s `develop`/`meta-check`, sync installed skill surfaces, or load lifecycle domain files into another item's normal execution.
