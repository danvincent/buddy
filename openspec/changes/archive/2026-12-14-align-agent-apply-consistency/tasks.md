# Tasks

## 1. Align shipped agent prompts with real commands

- [x] 1.1 Update `PROPOSE_PROMPT`, `UPDATE_PROMPT`, and `EXPLORE_PROMPT` in `src/config.ts` so all handoff text names `/apply` (or the `switch` tool) instead of `/opsx-apply`, states that `/apply <change>` is the explicit authorization and needs no second approval, and removes any "ask the user to approve again after /apply" instruction; verify with `tests/opsx-agents.test.ts` assertions that the prompts contain `/apply` and no `/opsx-apply` and read consistently with `README.md` (`bun test tests/opsx-agents.test.ts`).

## 2. Align discoverable skill files

- [x] 2.1 Replace `/opsx-apply` and other `/opsx-*` workflow-command references with real Buddy commands in `.pi/skills/openspec-propose/SKILL.md` (output prompt), `openspec-explore/SKILL.md`, `openspec-update-change/SKILL.md`, `openspec-apply-change/SKILL.md`, and any `/opsx-archive`/`/opsx-sync` handoff references in the other skills; rewrite handoff text to describe the `switch` tool (explicit yes) or direct `/apply <change>` (no second approval); verify with a `tests/guidance.test.ts` or `tests/opsx-agents.test.ts` test that scans the shipped skill index and asserts no `/opsx-apply` handoff references remain (`bun test`).

## 3. Correct blocked-apply status and vocabulary

- [x] 3.1 In `src/status.ts`, change `STATUS_MSG.awaitingAuth` to a fixed blocked/handoff-blocked value (e.g. `handoff blocked — no implementation started`), keep `STATUS_MSG.approvalWaiting` for the `switch` proposal, and update `src/repl.ts` `selectAgent` to report the blocked-apply state with that message; verify with `tests/status.test.ts` that the `/do`/`/apply` blocked case emits the new fixed message and the switch approval case still emits the approval-waiting message (`bun test tests/status.test.ts`).
- [x] 3.2 Update fixed-vocabulary assertions in `tests/opsx-agents.test.ts`, `tests/main.test.ts`, and `tests/status.test.ts` that reference the old string/expected message; verify all affected tests pass (`bun test`).

## 4. Docs and integration validation

- [x] 4.1 Update `README.md`, `docs/agent-rollout.md`, and `docs/protocols.md` to describe the corrected flow: `/apply <change>` is a single authorization producing an immediate Apply context with no second approval, blocked handoffs report a blocker (not "awaiting authorization"), and "awaiting approval" applies only to the `switch` tool; verify examples match `src/repl.ts` behavior.
- [x] 4.2 Run the full suite (`bun test`), typecheck (`bun run typecheck`), and `openspec validate align-agent-apply-consistency --strict`; verify all pass with no regressions to the switch approval boundary, tool schemas, config format, or prompt rendering.
