# Tasks

## 1. Roster on mode switch

- [x] 1.1 Implement harness-side `openspec list --json` roster builder (name, completed/total, recency, capped entries with total count); verify fixture tests with empty, small, and large change lists.
- [x] 1.2 Inject the roster into fresh mode history on `/plan` and `/do`; verify the new context contains CLI-reported data and no assumed paths, and that switches still clear prior history.

## 2. One-shot apply handoff

- [x] 2.1 Implement `/do <change>` validation, authorization recording, mode switch, and apply-instructions preload (tasks, progress, blocked state); verify first model turn contains everything needed with no discovery calls in fixture tests.
- [x] 2.2 Implement `/do` with no selection (list + ask) and unknown-change handling (list, mode unchanged, nothing executed); verify both paths in fixture tests.

## 3. Degraded access and integration
- [x] 3.1 Implement no-root/missing-CLI/CLI-failure paths with actionable messages and no side effects (no init, no artifact writes); verify fresh REPL starts normally in each case.
- [x] 3.2 Run typecheck and full Bun test suite; verify end-to-end `/plan` then `/do <change>` flow applies a tiny task in one go, and measure switch-time CLI latency for the benchmark. (list ~0.42s + apply ~0.44s per switch; benchmark p50 tool-launch ~1.3ms, RSS ~37MB)
