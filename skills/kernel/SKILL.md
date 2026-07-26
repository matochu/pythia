---
name: pythia:kernel
description: Manage kernel items via the meta workflow, or resolve a free-text request into operations, confirm, then execute. Delegates to kernel actions and session lifecycle only.
---

# Skill: /pythia:kernel

**Purpose**: Harness for kernel mutations and invariant checks on `scope_id: kernel-meta`, or resolve free text into operations first. Resolves via registry and plugin closure.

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

If explicit subcommand (`check`, `add`, `edit`, `copy`, `remove`): run Steps 1–5 once, then stop.

Otherwise: **Free-text resolve** → confirm → execute.

### Step 1 — bootstrap

Read `paths.md`. Resolve `KERNEL`, `SCOPES`. Hold `SCOPES/kernel-meta/`. Read `registry.md`.

### Step 2 — read the kernel

Per `meta:links` §Assembly for `meta:meta.workflow`:

- `meta/meta.workflow.md`
- `core/develop.action.md` + template, `meta/meta-check.action.md` + template
- Closure glossaries and rules
- `meta/items.standard.md`, `meta/links.standard.md` (Context-bound)
- `core/sessions.rule.md` and workflow `## Sessions`

### Step 3 — load vocabulary

1. Closure glossaries/rules
2. Meta workflow `## Glossary`
3. Develop and meta-check `## Glossary`
4. Context rows: `meta:items.standard`, `meta:links.standard`
5. All `meta/*.rule.md` in closure
6. `core:sessions` rule

### Step 4 — resolve subcommand and track

Track slugs per `meta:items` §Derived Conventions.

### Step 5 — run

`remove track`: per `meta:scopes` §Remove track.

Otherwise use `meta:meta.workflow` `## Sessions` and `core:sessions`:

**`check`**: open session → meta-check delegate → progress update → finalize session.

**Mutations**: open session → develop → progress update → fresh subagent meta-check → progress update → finalize session. Mutation author never runs meta-check on own work.

Explicit invocation: stop.
