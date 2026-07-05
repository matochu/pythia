---
name: pythia:action
description: Run one action of a kernel lifecycle for a track. Resolves everything from the path registry and the kernel, writes the artifact from the action template, and prints the next route.
---

# Skill: /pythia:action

**Purpose**: Run **exactly one** action of a kernel lifecycle for one track, then stop. No lifecycle knowledge and no paths are hardcoded here — the skill reads everything from the path registry and the kernel itself.

## Input Formats

```
/pythia:action <action>                          # track auto-detected from chat context
/pythia:action <action> <track>                          # track resolved to its existing scope
/pythia:action <action> <track> --scope <scope-id>       # explicit scope, e.g. first write of a new track
/pythia:action <action> <track> --lifecycle <id>         # when more than one lifecycle is installed
/pythia:action scope <scope-id>                          # container action: reconcile/open a scope, no track
```

`<track>` is the semantic slug for one unit of work; `<scope-id>` is the semantic container it lives in (`KERNEL/rules/scopes.md`) — the two are independent, a scope is not derived from a track. `scope` is a container action (`KERNEL/rules/scopes.md`, `KERNEL/actions/scope/action.md`): it takes a `<scope-id>` positionally instead of a track, and belongs to no lifecycle.

## Instructions for user

- `/pythia:action spike self-proof` — write the spike spec for track `self-proof`.
- `/pythia:action develop self-proof` — run one build round.
- `/pythia:action evaluate self-proof` — gate: run checks, emit verdict.
- If no track is given, the skill infers it from the chat context (most recent track reference).

## Instructions for model

Run one action and stop. Never run a second action in the same turn.

### Step 1 — bootstrap from the path registry

Read the workspace path registry (`paths.md`). Resolve:

- `KERNEL` — the zone named `Kernel`.
- `SCOPES` — the zone named `Scopes`.

No literal paths anywhere. Every path is derived from these variables.

### Step 2 — read the kernel

The kernel defines its own structure; read it rather than assume it. Load the relevant item files:

- Lifecycle: `KERNEL/lifecycles/<id>/lifecycle.md` — contains the machine block, `## Glossary`, `## Blocks`, optional `## Context`, `## Loops`, artifact layout. Skip this for a container action (e.g. `scope`), which belongs to no lifecycle.
- Action card: `KERNEL/actions/<action>/action.md` — contains the machine block and `## Glossary`.
- Action template: `KERNEL/actions/<action>/template.md`.
- Kernel-wide vocabulary: all Markdown files under `KERNEL/glossary/`.
- Kernel-wide rules: all Markdown files under `KERNEL/rules/`.

### Step 3 — load vocabulary and rules

Read vocabulary in order; later layers extend earlier ones:

1. All files under `KERNEL/glossary/` — `terms.md` (what each primitive noun means) and `cards.md` (the field schema for each machine-block kind). Kernel-wide, always loaded, regardless of which action or lifecycle is running.
2. `## Glossary` section of the lifecycle file — lifecycle-specific terms (skip for a container action).
3. `## Glossary` section of the action card — action-specific terms.
4. The lifecycle's `## Context` table, if present (`KERNEL/rules/context.md`): collect every row whose `action` column matches `<action>`, and read the listed files as the last layer, after 1–3. This is the only context-assembly step — any skill delegating to this resolve path (including a harness skill invoking an action on your behalf) goes through this same step, never a second one.

Do not guess field or term meanings. Do not re-define anything already in a glossary layer.

Then read all Markdown files under `KERNEL/rules/` and follow them.

### Step 4 — resolve lifecycle, track, and scope

If `<action>` is `scope` (a container action): the positional argument is a `<scope-id>`, not a track; there is no lifecycle to read. Skip the rest of this step and go straight to Step 5.

Otherwise:

- Lifecycle `<id>`: from `--lifecycle`, or the single folder under `KERNEL/lifecycles/`.
- Read the lifecycle file: `entry`, `actions`, `scope_suffix`, `scope_id` (when present), `## Blocks`, `## Context` (when present), `## Loops`.
- `<track>`: from input, or infer from chat context (most recent track reference or active spike).
- Scope dir — resolved, never derived from `<track>`:
  1. `--scope <scope-id>` given: use `SCOPES/<scope-id>/`.
  2. Otherwise, read the resolved lifecycle's action cards. For this `<track>`, build candidate artifact paths by substituting `{track}` into each action's `writes:` value (when `writes:` is absent, default `<action-id>/{track}.{action-id}.md`). Search scope folders under `SCOPES/` for one that already contains any of those paths. If exactly one matches, use it.
  3. If none match and this is the lifecycle's `entry` action: pick a `scope-id` — use the lifecycle machine block's `scope_id` when present; otherwise default `<track><scope_suffix>`. Run `scope` on it to create or reconcile `scope.md` (`KERNEL/rules/scopes.md`), then proceed.
  4. If none match and this is not the `entry` action, or more than one scope matches: stop and ask which scope.
- Action card: `KERNEL/actions/<action>/action.md`.

### Step 5 — run the action

Resolve process-block bindings from the lifecycle's `## Blocks` table for this `<action>`. For each `runs` (or other process-block) row whose `when:` applies to this invocation (`full-only` = only when the harness skill invoked the action in full-run mode, not for targeted partial calls like `check <path>`):

- **`open`**: before step 5.1. One run per task — on develop retry laps, reuse `activeRunId`; do not call `open` again until `close`.
- **`capture`**: after step 5.3 (artifact write).
- **`close`**: after step 5.6 (next route printed).

Config comes from the binding row's `config` column. Document blocks (metadata, decision-log) still render per `KERNEL/rules/blocks.md`; only process blocks execute hooks here.

1. Load `reads` artifacts (relative to scope dir; skip missing — preferred, not required).
2. Do the action's work.
3. Write the `writes` artifact by filling the action's `template.md`, honoring `output_mode` as defined by the kernel rules (`append` | `promote` | `reconcile`).
4. If the action is a gate (`verdicts` present): run each `Checks` entry, compare to `expect`, derive verdict from `Verdict rule`. Record verdict in artifact `Metadata`.
5. Unless this run was `scope` itself: update this track's row in the scope's `scope.md` `## Tracks` table (`KERNEL/rules/scopes.md`) — entry artifact, latest round, latest verdict if any. If the row has drifted further than one action's worth of state, run `scope` instead of hand-patching it.
6. Print `next` (verdict → action, `report` for a container action, or `done`). Stop.
