---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel operates correctly from natural-language requests. Harness only — tested subagents get `KERNEL/entry.md`, `SCOPES:`, and the literal `User:` line.

**Never mutate `.pythia/config/paths.md`.**

Executor of `core:runs` bound to `selftest:selftest` (`selftest/selftest.lifecycle.md` `## Blocks`). Read `core:runs` before this skill.

**Hook map**:

- `open` = Step 2.2
- `capture` = Step 3.10 and Step 4.1-4.4
- `close` = Step 4.5-4.6
- `clean` = Step 6

## Input Formats

```
/pythia:selftest <scenario-id>
/pythia:selftest <namespace>:<scenario-id>
/pythia:selftest all
/pythia:selftest evaluate [last N | <run-id>... | <scenario-id>]
/pythia:selftest clean <run-id | all>
```

## Instructions for model

### Step 1 — load rules and scenarios

1. Read `core:runs` in full.
2. Read `selftest:scenarios` in full.
3. Resolve scenario: `**/*.scenario.md` across **enabled** domain plugins (not `selftest/` runner plugin). Bare id when unique among enabled scenarios; else `change:change-new-work` style.

### Step 2 — open or resume the run

Per `core:runs` `open` hook (`runner: selftest; workspace: scopes/; gate: running-ask`).

### Step 3 — run each tested step

Per `selftest:scenarios`. Subagent prompt: `entry.md` + `SCOPES:` + literal `User:` only.

### Step 4 — close, report, transcripts

Per `selftest:scenarios` §Transcripts and `selftest:selftest` action card. Scenario ids in reports use `namespace:id` (e.g. `change:change-new-work`).

### `evaluate` subcommand

Triage only — no sandbox, no tested subagent. Per `selftest:test-evaluate` action.

### Step 6 — `clean`

Explicit `/pythia:selftest clean` only. Never implicit.
