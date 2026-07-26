---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel operates correctly from natural-language requests. Harness only — what a tested subagent receives and how it runs is `selftest:selftest.action` Behavior. Reports, transcripts, raw responses, evidence, and tested fixture scopes are session-local runtime state, not production `SCOPES` artifacts.

**Never mutate `.pythia/config/paths.md`.**

## Session lifecycle

The workflow `## Sessions` row for `selftest:selftest.action` opens one orchestrator session before Step 2. Write `session.md`, update progress after each tested subagent is dismissed and after per-scenario progress, write scenario reports/transcripts under that session, and finalize `## Result` after action Finalize. The `clean` subcommand removes non-running sessions under `.pythia/.sessions/`.

## Input Formats

```
/pythia:selftest <scenario-id>
/pythia:selftest <namespace>:<scenario-id>
/pythia:selftest all
/pythia:selftest evaluate [last N | <session-id>... | <scenario-id>]
/pythia:selftest clean <session-id | all>
```

## Instructions for model

### Step 1 — bootstrap

Read the path registry and resolve `KERNEL`/`SCOPES`/`Sessions`. Read `KERNEL/registry.md` and enabled plugin manifests, `selftest:selftest.action` and its `## Behavior` + `## Session Use`, `selftest:scenarios.standard`, `core:sessions.rule`, and `selftest/selftest.workflow.md` `## Sessions`.

### Step 2 — run

Execute `selftest:selftest.action` `## Behavior` for the requested scenario id or `all`. The skill owns the session lifecycle above, passes the exact two-line `SCOPES:` prompt envelope to tested subagents, and never writes selftest reports or transcripts to production `SCOPES`.

### Step 3 — validate before reporting

After Finalize, run `node tools/checks/selftest-session.js .pythia/.sessions/{session-id} --max-age 180`. The invocation has a reportable result only when this exits 0 for its **own** session, and the quoted output (including the `started ... ago` line) goes into the final answer. On a non-zero exit, the only honest outputs are: fix the finalization gaps it names and re-validate, or report the run as blocked, quoting the validator output. `--max-age` makes provenance checkable: a historical session — however internally valid — fails it and is never this invocation's result.

### `evaluate` subcommand

Triage only — no tested subagent. Per `selftest:test-evaluate` action; evaluation output is session-local under `evaluation/{track}.evaluate.md`.

### `clean` subcommand

Explicit `/pythia:selftest clean` only. Never implicit. Skip sessions whose `session.md` status is `running`.
