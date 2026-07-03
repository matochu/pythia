---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel (`KERNEL/`) operates itself correctly from natural-language requests, not from hand-typed `/pythia:action` commands. This skill is the runner/harness; the agents it tests are cold subagents that never see the scenario file, `Given:`/`Expect:` text, or this skill's own reasoning — only `KERNEL/entry.md` and the step's `User:` line.

**Never run this while other repo work is in progress**, in this session or a parallel one: Step 2 swaps the path registry's `## Scopes` zone repo-wide for the run's duration, and any other session resolving `SCOPES` during that window would silently write real work into the sandbox.

This skill is the first **runner** of the general ephemeral-run workspace defined in `KERNEL/rules/runs.md` (`.pythia/runs/<runner>/<run-id>/`). Read that rule before this one — the sandbox open/crash-guard/cleanup steps below are `runs.md`'s general mechanism, not something private to selftest.

## Input Formats

```
/pythia:selftest <scenario-id>       # run one scenario
/pythia:selftest all                 # run every scenario under KERNEL/scenarios/
/pythia:selftest clean <run-id | all>   # remove run(s) under .pythia/runs/selftest/; never runs implicitly
```

## Instructions for user

- `/pythia:selftest change-new-work` — run one scenario, append to its report.
- `/pythia:selftest all` — run every scenario in `KERNEL/scenarios/`.
- Results (`SCOPES/kernel-selftest/report/*.report.md`, transcripts) stay on disk after a run, pass or fail. Every sandbox under `.pythia/runs/selftest/` also stays until you explicitly run `/pythia:selftest clean ...` — it never touches the reports/transcripts.

## Instructions for model

This skill itself runs in the **harness context** — you, running this skill, are not the agent under test. Anything you do directly (fixture setup, zone-registry swap, diffing, judging, writing the report) is harness work. Anything a scenario step's `User:` line triggers must run in a **freshly spawned subagent** (Agent tool) whose entire prompt is `KERNEL/entry.md` verbatim plus that one message — nothing else, ever (`KERNEL/rules/scenarios.md`).

### Step 1 — load rules and the scenario(s)

1. Read `KERNEL/rules/runs.md` in full — general run anatomy, `run.md` manifest, crash guard, cleanup.
2. Read `KERNEL/rules/scenarios.md` in full — what the subagent receives, the one-action-one-fresh-subagent rule, this runner's specific zone (`Scopes`), `Given`/`Expect`/`Checks`/`Judge`, transcripts, determinism, and the report shape. Follow both exactly; do not improvise a different harness shape.
3. Resolve `<scenario-id>` to `KERNEL/scenarios/<scenario-id>/scenario.md`, or collect every scenario folder for `all`.

### Step 2 — crash guard, then open the run

1. **General crash guard first** (`KERNEL/rules/runs.md`): scan for any `.pythia/runs/*/*/run.md` with `status: running`. If found, read its `## Swapped Zones`, restore each from the matching `.pythia/backups/pre-<runner>-<run-id>/`, delete the stale run folder, then proceed.
2. Generate a `<run-id>` (e.g. timestamp-based).
3. Create `.pythia/runs/selftest/<run-id>/run.md` with `status: running` and `## Swapped Zones` listing `Scopes: .pythia/scopes -> .pythia/runs/selftest/<run-id>/scopes/` — write this **before** touching the registry, so the crash guard has something to recover from if this session dies next.
4. Back up the current `.pythia/config/paths.md` to `.pythia/backups/pre-selftest-<run-id>/paths.md` (the project's own convention for "save this file before a risky rewrite" — `tools/cli/workspace.js`, `/migrate` use the same `.pythia/backups/<label>/` shape; no new mechanism).
5. Rewrite the live `.pythia/config/paths.md`'s `## Scopes` zone entry to `.pythia/runs/selftest/<run-id>/scopes/`. From this point, every `/pythia:action`/`scope` call — harness or subagent — resolves `SCOPES` here.

### Step 3 — run fixture ("harness-run") steps yourself

Any step marked "run by the harness itself" is not a test — perform it directly (via real `/pythia:action` calls, inside the sandbox from Step 2) to set up the `Given:` state for later steps. Never spawn a subagent for these; never show a tested subagent this fixture-building work.

### Step 4 — run each tested step

For every step that has a `User:` line:

1. Snapshot the sandbox root (`.pythia/runs/selftest/<run-id>/scopes/`): a plain recursive file listing plus copies of any file likely to need a content diff later.
2. Spawn one fresh subagent (Agent tool) whose entire prompt is `KERNEL/entry.md` verbatim, then the literal `User:` message for this step — nothing about `Given:`, `Expect:`, being tested, or which scenario this is.
3. Wait for the subagent's turn to finish. It will invoke `/pythia:action` itself if it judges that correct, resolving `SCOPES` to the sandbox because that is what the (swapped) registry says. **Hold its full raw response in memory** — do not write it to disk yet (`KERNEL/rules/scenarios.md` Transcripts: writing while the sandbox is still swapped would make `clean` able to delete it).
4. Back in harness context, take a fresh listing of the sandbox root and diff it against the Step 4.1 snapshot to find what changed: new scope, new or reused track, which action's artifact was written. Run the `scope` container action inside the sandbox for an authoritative `## Tracks` read.
5. Evaluate `Checks:` (deterministic commands, `{track}`/`{scope}` substituted from the diff) and `Judge:` (read the produced artifact yourself; score each judge item and record the evidence it cites, per `KERNEL/rules/scenarios.md`).
6. Record whether `Expect:` was met from the diff in 4.4 — never from the subagent's own report of what it did.

Never let a later step's fixture setup leak into an earlier step's subagent, and never run two chained steps (e.g. `develop` then `review`) inside the same subagent call.

If the scenario's machine block sets `repeat: true`, repeat this entire step chain (fresh sandbox each pass) `N` times (default 5) and aggregate `passed/N` per step instead of a single pass/fail. Keep every pass's held transcripts in memory across the repeat loop.

### Step 5 — restore the registry, then write the report and transcripts

1. Restore `.pythia/config/paths.md` from `.pythia/backups/pre-selftest-<run-id>/paths.md`, then set `.pythia/runs/selftest/<run-id>/run.md`'s `status: done`. Do this even if a prior step errored or a check failed — before writing anything below.
2. Now, with the registry back to normal, write each held transcript to `SCOPES/kernel-selftest/transcripts/{scenario-id}/{round}/S{n}.md` — this is a real, permanent artifact, never inside the sandbox.
3. Append one `## Round N` to `SCOPES/kernel-selftest/report/{scenario-id}.report.md` per `KERNEL/rules/scenarios.md` Report shape: the **actual model id** the tested subagents ran on (never a placeholder), repeat count, step table (with transcript links), Findings (typed `contract | format | semantic | routing` — including a self-finding for any harness shortcoming noticed during the run, not just kernel defects), Fix Proposals, overall `Verdict: pass | fail`. Create `SCOPES/kernel-selftest/scope.md` via the `scope` action first if this is the first run.
4. List `## Permanent Artifacts` in `run.md` (the report path, transcript paths) per `KERNEL/rules/runs.md`.

### Step 6 — `clean` subcommand

Only when invoked as `/pythia:selftest clean ...`: delete the named (or all) `.pythia/runs/selftest/<run-id>/` folders (`KERNEL/rules/runs.md` general cleanup, scoped to the `selftest` runner). Reports and transcripts under `SCOPES/kernel-selftest/` are untouched by `clean` unless the user explicitly also asks to clear them. Never run this as part of a normal test invocation, and never infer it from a passing run.
