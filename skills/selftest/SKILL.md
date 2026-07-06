---
name: pythia:selftest
description: Run kernel self-test scenarios against fresh subagents to prove the kernel resolves natural-language requests correctly, then write a report. Cleanup is a separate subcommand, never automatic.
---

# Skill: /pythia:selftest

**Purpose**: Prove the kernel (`KERNEL/`) operates itself correctly from natural-language requests, not from hand-typed `/pythia:action` commands. This skill is the runner/harness; the agents it tests are cold subagents that never see the scenario file, `Given:`/`Expect:` text, or this skill's own reasoning — only `KERNEL/entry.md`, an explicit `SCOPES:` line for the sandbox, and the step's `User:` line.

**Never mutate `.pythia/config/paths.md`.** The harness keeps `sandboxScopes` in session memory; tested subagents get it via `SCOPES: …` in their prompt.

This skill is the executor of the `runs` process block (`KERNEL/blocks/runs/block.md`) bound to the `selftest` action (`KERNEL/lifecycles/selftest/lifecycle.md` `## Blocks`). Read that block before this one — the sandbox open/crash-guard/cleanup steps below are hooks this skill executes itself, per its own hook map, not a private procedure re-derived from scratch.

**Hook map** (this skill is the executor, per `KERNEL/rules/blocks.md` §Hook Executor):

- `open` = Step 2.2 below.
- `capture` = Step 3.10 (progress update per tested step) and Step 4.1-4.4 (writing transcripts/report/scope reconcile).
- `close` = Step 4.5-4.6 (transcript retention gate, then runs-block close/archive).
- `clean` = Step 6, only on explicit `/pythia:selftest clean`, never inside a normal run.

## Input Formats

```
/pythia:selftest <scenario-id>       # run one scenario
/pythia:selftest all                 # run every scenario under KERNEL/scenarios/
/pythia:selftest evaluate [last N | <run-id>... | <scenario-id>]   # triage: re-verify past findings, no run opened
/pythia:selftest clean <run-id | all>   # remove run(s) under .pythia/runs/selftest/; never runs implicitly
```

## Instructions for user

- `/pythia:selftest change-new-work` — run one scenario, append to its report.
- `/pythia:selftest all` — run every scenario in `KERNEL/scenarios/`.
- `/pythia:selftest evaluate last 5` — triage the last 5 report rounds across all scenarios: which Fix Proposals are already closed by later kernel edits, which still stand, which the transcripts themselves contradict, and which are flaky. Mints a `triage-*` track, writes `SCOPES/kernel-selftest/report/triage-<slug>.evaluate.md`, archives on close; fixes nothing itself.
- Results are written as selftest scope track artifacts under `SCOPES/kernel-selftest/report/*.report.md` with supporting transcripts, then copied into `.pythia/runs/selftest/<run-id>/artifacts/` as that run's finalized evidence snapshot. Every sandbox under `.pythia/runs/selftest/` stays until you explicitly run `/pythia:selftest clean ...`.

## Instructions for model

This skill itself runs in the **harness context** — you, running this skill, are not the agent under test. Anything a scenario step's `User:` line triggers must run through the domain contract in `KERNEL/lifecycles/selftest/scenarios.md`.

### Step 1 — load rules and the scenario(s)

1. Read `KERNEL/blocks/runs/block.md` in full — general run anatomy, `run.md` manifest, hook semantics, cleanup.
2. Read `KERNEL/lifecycles/selftest/scenarios.md` in full. Follow its scenario, sandbox, transcript, and report contracts exactly.
3. Resolve `<scenario-id>` to `KERNEL/scenarios/<scenario-id>/scenario.md`, or collect every scenario folder for `all`.

### Step 2 — open or resume the run

1. Read base `.pythia/config/paths.md` once for `permanentScopes` (`## Scopes`, e.g. `.pythia/scopes/`). Do not edit it.
2. Execute the `runs` block's `open` hook per this lifecycle's binding config (`runner: selftest; workspace: scopes/; gate: running-ask`). Its own `running`→continue/new decision is a real user-facing interaction: **AskUserQuestion** Continue (resume `## Progress`) or New run (mark stale `failed`, then fresh) — this is UX mechanics this skill performs, not a restatement of the hook's mechanics.
3. Only after `open` returns a run: clear/replace any current working artifacts for this scenario track if needed; set `## Progress` to `scenario: <id>`, `step: S1`.
4. Hold `sandboxScopes`, `activeRunId`, and `heldTranscripts` in session memory for Steps 3–4.

### Step 3 — run each tested step

For every step section (`### S{n}`) that has a `User:` line:

1. **Apply `Given:`** per `KERNEL/lifecycles/selftest/scenarios.md` Scenario Shape — copy `files:` from the scenario folder into the sandbox; materialize `scope=` fixture state. Never spawn a subagent for this.
2. Snapshot the sandbox root and prepare any pre-step copies required by `KERNEL/lifecycles/selftest/scenarios.md` Check Placeholders.
3. **Production-tree guard (before spawn):** per `KERNEL/lifecycles/selftest/scenarios.md` §Sandbox Isolation — record workspace file state outside `sandboxScopes` (prefer `git status --porcelain` and `git diff --name-only` from repo root, excluding paths under `sandboxScopes`).
4. Spawn one fresh subagent (Agent tool) using the exact prompt contract from `KERNEL/lifecycles/selftest/scenarios.md` Tested Subagent Prompt.
5. Wait for the subagent's turn to finish and hold its **full verbatim raw response** in `heldTranscripts[{step}]` until the run is closed, per `KERNEL/lifecycles/selftest/scenarios.md` Transcripts. Do not paraphrase or summarize into `heldTranscripts` — store the spawn output as-is.
6. **Production-tree guard (after return):** diff production-tree state against the pre-spawn snapshot. If any path outside `sandboxScopes` changed, fail the run immediately — set `run.md` status `failed`, record `out-of-SCOPES change: <paths>` in `## Progress`, skip remaining scenario steps for this pass, and still proceed to Step 4 close/report so evidence is archived.
7. Back in harness context, discover the step result from sandbox evidence and a `scope` container-action reconcile, per `KERNEL/lifecycles/selftest/scenarios.md` Sandbox Isolation.
8. Evaluate `Checks:` and `Judge:` per `KERNEL/lifecycles/selftest/scenarios.md` Scenario Shape.
9. Record whether `Expect:` was met from the sandbox evidence in this step — never from the subagent's own report of what it did.
10. Update `run.md` `## Progress` for the next step.

**Subagent prompt hard boundary**: the subagent is required, but its prompt content must be exactly the tested payload from `KERNEL/lifecycles/selftest/scenarios.md` Tested Subagent Prompt: `KERNEL/entry.md` verbatim, one `SCOPES: <sandbox scopes root>` line, and the literal scenario `User:` line. The `User:` line may include explicit pre-confirmation text, or `--yes`, when the scenario author wants `/pythia:action` to continue after an unambiguous resolve. Do not add this skill text, scenario `Given:` / `Expect:` / `Checks:` / `Judge:`, harness explanations, run ids beyond the `SCOPES` path, implementation notes, or any chat narration. If the runner/tool UI would expose more than that payload to the subagent, stop and mark the run as a harness failure instead of spawning. The subagent's raw response is transcript evidence only; it is never a place to pass harness instructions.

Never let a later step's fixture setup leak into an earlier step's subagent, and never run two chained steps (e.g. `develop` then `review`) inside the same subagent call.

If the scenario's machine block sets `repeat: true`, repeat this entire step chain (fresh sandbox each pass) `N` times (default 5) and aggregate `passed/N` per step instead of a single pass/fail. Keep every pass's held transcripts in memory across the repeat loop.

### Step 4 — close the run, then write the report and transcripts

1. Even if a prior step errored or a check failed, before writing anything below: ensure `SCOPES/kernel-selftest/scope.md` exists via the `scope` action with lifecycle `selftest`; this is the internal selftest scope, not an ad hoc report folder.
2. Write each `heldTranscripts[{step}]` to `SCOPES/kernel-selftest/transcripts/{scenario-id}/ST{round}/S{n}.md` under `permanentScopes` using the transcript file shape in `KERNEL/lifecycles/selftest/scenarios.md` §Transcripts — `## Prompt Payload` (entry + SCOPES + literal `User:`) and `## Raw Response` (verbatim spawn output). One file per tested step; never skip a step or substitute a chat summary.
3. Resolve and run `KERNEL/actions/selftest/action.md` Behavior, filling `KERNEL/actions/selftest/template.md` and the report contract in `KERNEL/lifecycles/selftest/scenarios.md`. Report transcript links must point at the files written in step 2.
4. Run the `scope` action on `SCOPES/kernel-selftest/scope.md` so `## Tracks` reflects this scenario track's report metadata.
5. **Transcript retention gate:** before `close`, verify every tested step has its transcript file on disk and the report round file exists. If any are missing, set `run.md` status `failed`, record `harness contract failure: transcripts not materialized` in `## Progress`, and still write whatever evidence exists — do not claim pass.
6. Execute the `runs` block's `close` hook per the binding config (`archive: report, transcripts`) — it terminalizes `run.md` status, copies the finalized report/transcripts/evidence into `.pythia/runs/selftest/<run-id>/artifacts/`, and fills `## Permanent Artifacts` with real paths to the report and transcript files (never `chat summary only` or `not materialized`).

### `evaluate` subcommand — triage, not a scenario run

`/pythia:selftest evaluate [last N | <run-id>... | <scenario-id>]` is not a scenario run: skip Steps 2–3 entirely — no sandbox, no tested subagent, no scenario `run.md` for the scenario itself.

1. Mint a `triage-*` track slug from the invocation (e.g. `triage-last-5-2026-07-05`).
2. Execute the `runs` block's `open` hook per the `test-evaluate` binding (`runner: selftest; gate: running-ask; archive: track-artifacts; when: always`). Hold `activeRunId` and `{track}`.
3. Resolve and run `KERNEL/actions/test-evaluate/action.md` Behavior per the evaluate invocation args; `capture` after the evaluate artifact write.
4. Run `scope` on `SCOPES/kernel-selftest/scope.md` so `## Tracks` reflects the new triage track.
5. Execute `close` — archive the triage track file into `.pythia/runs/selftest/<run-id>/artifacts/`.

### Step 6 — `clean` subcommand

Only when invoked as `/pythia:selftest clean ...`: the `clean` hook (`KERNEL/blocks/runs/block.md`) deletes the named (or all) `.pythia/runs/selftest/<run-id>/` folders, scoped to `runner: selftest`. Current scenario track artifacts under `SCOPES/kernel-selftest/` are untouched by `clean` unless the user explicitly also asks to clear them. Never run this as part of a normal test invocation, and never infer it from a passing run.
