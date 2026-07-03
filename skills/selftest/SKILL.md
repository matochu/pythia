---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel (`KERNEL/`) operates itself correctly from natural-language requests, not from hand-typed `/pythia:action` commands. This skill is the runner/harness; the agents it tests are cold subagents that never see the scenario file, `Given:`/`Expect:` text, or this skill's own reasoning — only `KERNEL/entry.md`, an explicit `SCOPES:` line for the sandbox, and the step's `User:` line.

**Never mutate `.pythia/config/paths.md`.** The harness keeps `sandboxScopes` in session memory; tested subagents get it via `SCOPES: …` in their prompt (`KERNEL/rules/runs.md`).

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
- Results are written as selftest scope track artifacts under `SCOPES/kernel-selftest/report/*.report.md` with supporting transcripts, then copied into `.pythia/runs/selftest/<run-id>/artifacts/` as that run's finalized evidence snapshot. Every sandbox under `.pythia/runs/selftest/` stays until you explicitly run `/pythia:selftest clean ...`.

## Instructions for model

This skill itself runs in the **harness context** — you, running this skill, are not the agent under test. Anything you do directly (fixture setup, diffing, judging, writing the report) is harness work. Anything a scenario step's `User:` line triggers must run in a **freshly spawned subagent** (Agent tool) whose entire prompt is `KERNEL/entry.md` verbatim, then `SCOPES: <sandboxScopes>`, then the literal `User:` message — nothing else, ever (`KERNEL/rules/scenarios.md`).

### Step 1 — load rules and the scenario(s)

1. Read `KERNEL/rules/runs.md` in full — general run anatomy, `run.md` manifest, crash guard, cleanup.
2. Read `KERNEL/rules/scenarios.md` in full — what the subagent receives, the one-action-one-fresh-subagent rule, this runner's specific zone (`Scopes`), `Given`/`Expect`/`Checks`/`Judge`, transcripts, determinism, and the report shape. Follow both exactly; do not improvise a different harness shape.
3. Resolve `<scenario-id>` to `KERNEL/scenarios/<scenario-id>/scenario.md`, or collect every scenario folder for `all`.

### Step 2 — open or resume the run

1. Read base `.pythia/config/paths.md` once for `permanentScopes` (`## Scopes`, e.g. `.pythia/scopes/`). Do not edit it.
2. Find the **latest** `.pythia/runs/selftest/*/run.md` (by `started` in `## Metadata`, or newest `<run-id>`).
3. **Gate** (`KERNEL/rules/runs.md`): if latest `status: running` → **AskUserQuestion** Continue (resume `## Progress`) or New run (mark stale `failed`, then fresh). If `done`, `failed`, or no runs → new run; no question.
4. **New run**: only after the gate selects a new run, clear/replace any current working artifacts for this scenario track if needed. Generate `<run-id>`, `mkdir` `.pythia/runs/selftest/<run-id>/scopes/`, write `run.md` with `status: running`, `## Workspace` (`scopes: .pythia/runs/selftest/<run-id>/scopes/`), `## Progress` (`scenario: <id>`, `step: fixture`).
5. **Continue**: set `sandboxScopes` and `activeRunId` from that `run.md`; resume from `## Progress`.
6. Hold `sandboxScopes`, `activeRunId`, and `heldTranscripts` in session memory for Steps 3–5.

### Step 3 — run fixture ("harness-run") steps yourself

Any step marked "run by the harness itself" is not a test — perform it directly (via real `/pythia:action` calls, using `sandboxScopes` as `SCOPES`) to set up the `Given:` state for later steps. Never spawn a subagent for these; never show a tested subagent this fixture-building work.

### Step 4 — run each tested step

For every step that has a `User:` line:

1. Snapshot the sandbox root (`sandboxScopes`): a plain recursive file listing plus plain copies of any scope subtree later `Checks:` may diff. Store the copied scope dir where `{pre-step-copy}` resolves (`KERNEL/rules/scenarios.md` Check placeholders).
2. Spawn one fresh subagent (Agent tool) whose entire prompt is `KERNEL/entry.md` verbatim, then `SCOPES: <sandboxScopes>`, then the literal `User:` message for this step — nothing about `Given:`, `Expect:`, being tested, or which scenario this is.
3. Wait for the subagent's turn to finish. It will invoke `/pythia:action` itself if it judges that correct, using the injected `SCOPES` path. **Hold its full raw response in memory** — do not write it to disk yet (`KERNEL/rules/scenarios.md` Transcripts: writing while `run.md` is still `running` would race `clean`).
4. Back in harness context, take a fresh listing of the sandbox root and diff it against the Step 4.1 snapshot to find what changed: new scope, new or reused track, which action's artifact was written. Run the `scope` container action inside the sandbox for an authoritative `## Tracks` read.
5. Evaluate `Checks:` (deterministic commands; substitute check placeholders per `KERNEL/rules/scenarios.md` — `{track}`, `{scope}`, `{sandbox}`, `{sandbox-scope}`, `{pre-step-copy}`, and `{<check-id>}` paths bound by earlier checks in the same step) and `Judge:` (read the produced artifact yourself; score each judge item and record the evidence it cites, per `KERNEL/rules/scenarios.md`).
6. Record whether `Expect:` was met from the diff in 4.4 — never from the subagent's own report of what it did.
7. Update `run.md` `## Progress` for the next step.

Never let a later step's fixture setup leak into an earlier step's subagent, and never run two chained steps (e.g. `develop` then `review`) inside the same subagent call.

If the scenario's machine block sets `repeat: true`, repeat this entire step chain (fresh sandbox each pass) `N` times (default 5) and aggregate `passed/N` per step instead of a single pass/fail. Keep every pass's held transcripts in memory across the repeat loop.

### Step 5 — close the run, then write the report and transcripts

1. Set `.pythia/runs/selftest/<run-id>/run.md` `status` to `done` or `failed`. Do this even if a prior step errored or a check failed — before writing anything below.
2. Ensure `SCOPES/kernel-selftest/scope.md` exists via the `scope` action with lifecycle `selftest`; this is the internal selftest scope, not an ad hoc report folder.
3. Write each held transcript to `SCOPES/kernel-selftest/transcripts/{scenario-id}/ST{round}/S{n}.md` under `permanentScopes` — supporting evidence for the scenario track, never inside the sandbox.
4. Append one `## Round ST{N}` to `SCOPES/kernel-selftest/report/{scenario-id}.report.md` per `KERNEL/rules/scenarios.md` Report shape: metadata (`status`, `verdict`, `round`, `updated`, `run_id`), the **actual model id** the tested subagents ran on (never a placeholder), repeat count, step table (with transcript links), Findings (typed `contract | format | semantic | routing` — including a self-finding for any harness shortcoming noticed during the run, not just kernel defects), Fix Proposals, overall `Verdict: pass | fail`, and `Next: done`.
5. Copy the finalized report, transcripts, and any evidence needed for diagnosis into `.pythia/runs/selftest/<run-id>/artifacts/`.
6. Run the `scope` action on `SCOPES/kernel-selftest/scope.md` so `## Tracks` reflects this scenario track's report metadata.
7. List `## Permanent Artifacts` in `run.md` (the scope report/transcript paths and the run-local archive paths) per `KERNEL/rules/runs.md`.

### Step 6 — `clean` subcommand

Only when invoked as `/pythia:selftest clean ...`: delete the named (or all) `.pythia/runs/selftest/<run-id>/` folders (`KERNEL/rules/runs.md` general cleanup, scoped to the `selftest` runner). Current scenario track artifacts under `SCOPES/kernel-selftest/` are untouched by `clean` unless the user explicitly also asks to clear them. Never run this as part of a normal test invocation, and never infer it from a passing run.
