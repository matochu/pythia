---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel operates correctly from natural-language requests. Harness only — what a tested subagent receives and how it runs is `selftest:selftest.action` Behavior.

**Never mutate `.pythia/config/paths.md`.**

## Hook map

The process block bound to `selftest:selftest.action` in `selftest/selftest.workflow.md` `## Blocks` fires its hooks at these steps of this skill:

- `open` = before Step 2
- `capture` = during Step 2, after each tested subagent is dismissed and after per-scenario progress
- `close` = after Step 2 (action Finalize)
- `clean` = the `clean` subcommand

## Input Formats

```
/pythia:selftest <scenario-id>
/pythia:selftest <namespace>:<scenario-id>
/pythia:selftest all
/pythia:selftest evaluate [last N | <run-id>... | <scenario-id>]
/pythia:selftest clean <run-id | all>
```

## Instructions for model

### Step 1 — bootstrap

Read the path registry and resolve `KERNEL`/`SCOPES`. Read `KERNEL/registry.md` and enabled plugin manifests, `selftest:selftest.action` and its `## Behavior`, `selftest:scenarios.standard`, and the process block bound in `selftest/selftest.workflow.md` `## Blocks`.

### Step 2 — run

Execute `selftest:selftest.action` `## Behavior` for the requested scenario id or `all`. The bound process-block hooks fire around it per the `## Hook map` above.

### `evaluate` subcommand

Triage only — no tested subagent. Per `selftest:test-evaluate` action.

### `clean` subcommand

Explicit `/pythia:selftest clean` only. Never implicit.
