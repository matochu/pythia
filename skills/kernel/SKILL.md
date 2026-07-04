---
name: pythia:kernel
description: Manage kernel items using the meta lifecycle's item and link standards; v1 check is LLM-first.
---

# Skill: /pythia:kernel

**Purpose**: Thin harness for kernel item management. `check` delegates to the `meta` lifecycle's `check` action; `add`/`edit`/`copy`/`remove` are this skill's own orchestration over the item/link standard.

This skill is also the executor of the `runs` process block (`KERNEL/blocks/runs/block.md`) for the `check` and `remove` operations — see the hook map below.

**Hook map** (per `KERNEL/rules/blocks.md` §Hook Executor):

- `check all`: config comes from `KERNEL/lifecycles/meta/lifecycle.md` `## Blocks` (`runner: kernel; operation: check; when: full-only`). `open` = before the sweep; `capture` = after writing the raw sweep log and the scope-report round; `close` = after the fix plan is printed to chat.
- `remove`: this skill declares its own config (no lifecycle binding, since `remove` is skill orchestration, not a `meta`-lifecycle action): `runner: kernel; workspace: none; archive: report; gate: running-ask; operation: remove; when: always`. `open` = before the dry-run inventory; `capture` = after writing `remove.report.md`; `close` = after apply/abort.
- `add`/`edit`/`copy`: no `runs` binding — these never open a run.

## Input Formats

```
/pythia:kernel check [<path>|all]
/pythia:kernel add <kind> <id>
/pythia:kernel edit <kind> <id>
/pythia:kernel remove <kind> <id>
/pythia:kernel copy <kind> <src> <dst>
/pythia:kernel clean <run-id | all | <operation>>
```

## Instructions for user

- `/pythia:kernel check all` — run the LLM-first invariant check via the `meta` lifecycle; the permanent report lives at `SCOPES/kernel-meta/report/kernel.check.md`, the fix plan lands in chat.
- `/pythia:kernel add action demo` — scaffold a kernel item from the Anatomy in `KERNEL/lifecycles/meta/items.md`.
- `/pythia:kernel remove action demo` — dry-run by default: the edge inventory is written to the run's `remove.report.md` and shown in chat, then you are asked before any edit.
- `/pythia:kernel clean check` — delete all kernel runs of one operation; `clean <run-id>` and `clean all` also work. Never runs implicitly.

## Instructions for model

Read `KERNEL/lifecycles/meta/items.md` and `KERNEL/lifecycles/meta/links.md` in full before doing any kernel-management work. These files own item anatomy, edge grammar, invariants, and finding schema; do not reconstruct the standard from memory.

### `check`

`/pythia:kernel check all` — resolve and run `KERNEL/actions/check/action.md` Behavior for track `kernel` **--lifecycle meta**. The action's own Behavior owns the sweep, the raw-sweep-log/scope-report split, and the fix plan; this skill only executes the `runs` block hooks around it per the hook map above.

`/pythia:kernel check <path>` (targeted) — resolve and run the same action Behavior, restricted to `<path>`. Per the `meta` lifecycle's binding (`when: full-only`), hooks stay inactive for a targeted call: no run is opened, findings go to chat only, no round is written.

### `add`

Scaffold the requested item from the matching Anatomy in `KERNEL/lifecycles/meta/items.md`. For actions, create `action.md` and `template.md` atomically. After writing, delegate to `check <touched>` (chat-only, no run).

### `edit`

Edit only the target item and the edges required by `KERNEL/lifecycles/meta/items.md` removal/link contracts. After writing, delegate to `check <touched>` (chat-only, no run).

### `remove`

1. **Gate**: `open` hook per this skill's own config above.
2. **Dry-run**: write the full inventory of incoming and outgoing machine edges and prose edges that must change to `.pythia/runs/kernel/<run-id>/remove.report.md` (`capture` hook).
3. **Show and ask**: present the same inventory in chat, then ask before applying any edit.
4. **Apply or abort**: on confirmation, edit only the listed edge sites and the removed item itself, delegate to `check <touched>` (chat-only), and mark the run `done` (`close` hook). On rejection or interruption, mark `failed` — the run stays as evidence.

### `copy`

Copy the source item, rename ids and paths consistently, then verify I2 and delegate to `check <touched>` (chat-only, no run).

### `clean`

`/pythia:kernel clean <run-id | all | <operation>>` executes the `runs` block's `clean` hook, scoped to `runner: kernel` (mirror of `/pythia:selftest clean`). The `<operation>` form (e.g. `clean check`) deletes every kernel run whose `run.md` has that `operation:` value. Skip runs with `status: running` with a warning. Never run implicitly.

## Boundaries

This skill does not run lifecycle actions other than delegating to `meta`'s `check`, sync installed skill surfaces, or load lifecycle domain files into another lifecycle's normal action execution.
