---
name: pythia:kernel
description: Manage kernel items via the meta lifecycle's develop/meta-check loop; this skill only delegates and executes hooks.
---

# Skill: /pythia:kernel

**Purpose**: Thin harness for kernel item management. Mutations (`add`/`edit`/`remove`/`copy`) and standalone checks each mint a task track slug, open a `runner: kernel` run, delegate to `develop`/`meta-check` on that track in the shared `kernel-meta` scope, then `close` archives that task's artifacts. This skill carries no check/mutation semantics of its own — the standard lives in `KERNEL/lifecycles/meta/items.md`/`links.md`, bound to both actions via that lifecycle's `## Context`.

**Hook map** (per `KERNEL/rules/blocks.md` §Hook Executor):

- `add`/`edit`/`remove`/`copy`: `open` before the develop delegation (develop binding, `when: always`); hold `activeRunId` and `{track}` for retry D-rounds on the same run; `capture` after each develop/meta-check artifact write; `close` after `meta-check:pass` (develop binding owns close).
- `check all`: mint a `check-*` track; `open`/`capture`/`close` via the meta-check binding (`when: full-only`); no develop artifact.
- `check <path>`: no hooks — chat-only findings per the meta-check action card.

## Input Formats

```
/pythia:kernel check [<path>|all]
/pythia:kernel add <kind> <id>
/pythia:kernel edit <kind> <id>
/pythia:kernel remove <kind> <id>
/pythia:kernel copy <kind> <src> <dst>
```

## Instructions for user

- `/pythia:kernel check all` — full invariant sweep as a new `check-*` task; findings land in `SCOPES/kernel-meta/report/check-<slug>.meta-check.md` and the run archive.
- `/pythia:kernel add action demo` — mints a task slug, opens a run, writes a develop D-round, auto-spawns a fresh subagent for meta-check, closes the run on pass.
- `/pythia:kernel remove action demo` — dry-run first: a develop round records the full edge inventory as evidence, then you are asked before any edit is applied.

## Instructions for model

### Task slug minting

- Mutations: derive a slug from the goal (`add action demo` → `add-demo-action`, `copy action a to b` → `copy-a-to-b-action`).
- `check all`: `check-<date-or-purpose>` (e.g. `check-2026-07-05`).
- Hold `{track}`, `activeRunId`, and scope dir `SCOPES/kernel-meta/` for the whole task.

### `check`

`/pythia:kernel check [<path>|all]` — resolve and run `KERNEL/actions/meta-check/action.md` Behavior for the minted `{track}` **--lifecycle meta**.

- **`check all`**: execute runs hooks (`open` → sweep → write `check.report.md` at run root → append C-round → chat fix plan → `close` with track archive).
- **`check <path>`**: no run, no scope write — chat-only findings.

### `add` / `edit` / `copy`

1. Mint `{track}`; execute `open` (develop binding); resolve and run `KERNEL/actions/develop/action.md` Behavior for `{track}` **--lifecycle meta**, with the mutation as this round's task. `capture` after the D-round write.
2. Auto-spawn a **fresh subagent** (Agent tool) to resolve and run `KERNEL/actions/meta-check/action.md` Behavior for the same `{track}` **--lifecycle meta** (post-mutation mode). `capture` after the C-round write. The mutation author never gates their own mutation.
3. Route on verdict: `pass` → `close` (archive task artifacts + scope snapshot), remind to commit kernel changes. `fail` → another develop round on the **same run** (no second `open`) until `pass` or `rounds>3 -> human`.

### `remove`

A `remove` mutation is two develop rounds on the same `{track}` run, not one:

1. **D{n} (dry-run)**: resolve and run `develop` Behavior with task "remove `<kind>` `<id>`"; no file edits — `### Evidence` is the full edge inventory; `### Handoff` states "awaiting user confirmation; no files touched."
2. **Show and ask**: present the inventory in chat, then ask before applying.
3. **Confirmed** → **D{n+1} (apply)**: new develop round makes exactly the listed edits, links D{n} (`- closes: [D{n}](...)@based-on`). Then auto-spawn meta-check as in `add`/`edit`/`copy`.
4. **Rejected** → D{n} stands with "aborted by user" handoff; no apply round, no meta-check, no `close`.

## Boundaries

This skill does not run lifecycle actions other than delegating to `meta`'s `develop`/`meta-check`, sync installed skill surfaces, or load lifecycle domain files into another item's normal execution.
