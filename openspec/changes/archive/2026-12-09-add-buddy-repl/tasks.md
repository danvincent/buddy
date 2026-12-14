# Tasks

## 1. Executable and local setup

- [x] 1.1 Add TypeScript/Bun package, executable entry point, typecheck and test commands; verify clean installation and executable startup on Linux without another coding-agent CLI.
- [x] 1.2 Implement private ~/.buddy initialization, validated plan/do provider-model-context selections, atomic credential storage, and preserve-existing prompt defaults; verify temporary-home tests cover permissions, malformed config, missing prompts, and preservation of user edits.
- [x] 1.3 Document Linux/Bun/bash/OpenSpec prerequisites, setup, config schema, model selection, and user-editable prompt paths; verify documented setup with a fresh temporary home.

## 2. Direct authentication and inference

- [x] 2.1 Verify current Copilot device registration, inference credential refresh, endpoint/header requirements, and supported tool-capable model protocols using current provider documentation; deliver dated protocol notes and redacted fixtures, stopping with an explicit blocker if legitimate direct access is unavailable.
- [x] 2.2 Implement Buddy-managed Copilot device login and credential refresh; verify fixture tests for pending, slow_down, denial, expiry, success, refresh failure, and secret-free diagnostics; document account/entitlement requirements.
- [x] 2.3 Verify OpenCode Zen and Go hosted endpoint/auth/model protocols, implement masked API-key login and direct requests; verify separate service fixtures for valid credentials, unauthorized access, unavailable models, and no silent model substitution; document login and tested protocols.
- [x] 2.4 Implement normalized streaming text/tool-call/usage parsing for supported provider protocols; verify split SSE chunks, split JSON/tool arguments, multiple calls, completed-call dispatch, interrupted streams, and invalid payloads with fixture tests.
- [x] 2.5 Implement request abort/error recovery and managed-secret redaction without automatically replaying dispatched commands or exporting credentials to jobs; verify network/401/429 fixtures leave REPL usable and spawn count unchanged after failure; document retry and arbitrary-bash security limits.

## 3. Bash jobs and incremental output

- [x] 3.1 Implement the sole bash tool schema with validated execute/status/read/cancel operations and cwd checks; verify unknown tools, invalid fields, and unknown PIDs never spawn or signal processes, and both mode requests expose exactly one tool.
- [x] 3.2 Implement asynchronous bash process groups, owned child registry, private output logs, and immediate PID/log receipts; verify a sleep command returns before completion, spawn errors report correctly, and stdout/stderr remain on disk.
- [x] 3.3 Implement bounded UTF-8-safe incremental output, omission metadata, explicit range reads, aggregate request limits, and terminal notifications independent of offsets; verify large output, split multibyte characters, no duplicate bytes, and silent completion in job tests.
- [x] 3.4 Implement TERM/KILL cancellation, child reaping, interrupt/exit cleanup, and completed-job PID safety; verify integration tests with grandchildren, repeated cancel, unknown/reused PID simulation, and clean shutdown with active jobs.
- [x] 3.5 Document tool operations, cwd behavior, cancellation, private log paths, session cleanup, failed-session retention, and unbounded disk-output risk; verify examples against local job integration tests.

## 4. Repository instructions and skills

- [x] 4.1 Implement root/nested AGENTS.md discovery, scoped ordering, loaded-content fingerprints and refresh; verify temporary-repository tests cover nested precedence, unrelated subtrees, changed files, and conflicts with Plan authorization; document instruction scope.
- [x] 4.2 Implement standard SKILL.md metadata discovery in repository .agents/.pi/.opencode and ~/.buddy roots with deterministic precedence and selected paths; verify standard YAML metadata, malformed entries, duplicates, absent directories, and symlink/reference resolution in fixture tests; document npx-skills-compatible placement without adding an installer.
- [x] 4.3 Integrate metadata-only skill index and on-demand bash reads; verify request snapshots exclude unused skill bodies and resolve selected references from the correct directory.
- [x] 4.4 Add explicit guidance-edit instructions and context invalidation in both modes; verify controlled-agent fixtures edit only requested AGENTS.md/skill content, refresh the changed text, and do not enter implementation from Plan; document the narrow Plan guidance-edit exception and lack of sandbox enforcement.

## 5. Targeted OpenSpec REPL

- [x] 5.1 Implement Plan-default REPL with /plan, /do, /login, /exit, streaming display, selected-change state, and running-job mode-switch handling; verify user-only /do authorization, separate model/prompt choices, active-job cancellation/waiting, and fresh handoff context in integration tests.
- [x] 5.2 Write compact default system-plan.md preserving root/store/context resolution, material clarification, project inspection, artifact closure, skip/conditional rules, dependency rereads, validation, and final stop; verify controlled-agent fixtures against initialized, no-root, invalid-store, customized-schema, skipped-specs, and name-conflict projects.
- [x] 5.3 Write compact default system-do.md preserving fresh apply context, blocked states, action scope, task checks, stale-checkbox refresh, progress verification, and no auto-archive; verify fixtures for missing artifacts, stale task text, verified completion, and implementation blockers.
- [x] 5.4 Document targeted propose/apply examples and explicit handoff, including store-backed roots and authorization to initialize; verify examples with the installed OpenSpec CLI in temporary projects without modifying this change's implementation state.

## 6. Request batching and context budget

- [x] 6.1 Implement launch batching and local event coalescing with ordered tool receipts and labeled later job observations; verify two independent jobs start before completion, ready events share one follow-up, quiet jobs trigger zero inference polling, and dependency-sensitive shell scripts keep order.
- [x] 6.2 Implement stable single-copy mode prefixes, changed-guidance replacement, incremental job observations, and context-limit preflight with response reserve; verify request snapshots have no duplicated instructions/log bytes and a small-budget fixture pauses without silently removing required evidence.
- [x] 6.3 Add a small reproducible benchmark for tool-launch latency, idle RSS, serialized request bytes, request count, and provider usage where available; deliver named Linux/Bun measurements and document stateless full-history transmission and provider-specific cache limitations.

## 7. End-to-end acceptance

- [x] 7.1 Run typecheck and complete Bun test suite; verify a controlled end-to-end Plan session creates validated OpenSpec artifacts, waits for explicit /do, then Do applies and verifies a tiny task while honoring repository guidance, on-demand skills, and async logs.
- [x] 7.2 Run account-backed login and text-plus-bash smoke tests directly against Copilot, OpenCode Zen, and OpenCode Go with supported configured models; record tested models/protocols and redacted outcomes, or report missing credentials/entitlements as blockers rather than claiming provider support verified. (2026-12-07: Go `glm-5.3-flash` chat 200 streaming via `scripts/smoke-opencode.ts`; Zen `/models` 200, chat blocked by account billing/quota; Copilot untested — no credentials.)
- [x] 7.3 Run Linux shutdown and context-budget integration checks with concurrent jobs; verify no owned children remain, output stays bounded, unchanged context is not duplicated, and no other coding-agent CLI executes; deliver final acceptance results and benchmark summary.

## 9. Local Unsloth provider

- [x] 9.1 Add `local` provider config (base URL default `http://localhost:8888`, model `qwen4`, key from `UNSLOTH_API_KEY` with stored-credential fallback); verify config validation, key precedence, and no hosted/session headers on local requests with fixture tests.
- [x] 9.2 Wire local adapter through the shared OpenAI-compatible SSE path; verify keyed chat, structured tool calls, and visible failures for unreachable endpoints or missing keys; verify chat path against the running Unsloth endpoint and record it in docs/protocols.md. (2026-12-08: single sanctioned probe — structured bash call returned, parsed, dispatched via buddy's own stack; recorded in docs/protocols.md.)
- [x] 9.3 Document local setup, env key, model choice, and tool-capable model requirement; note structured-calls-only behavior for variable local tool output.

## 10. Automatic context compaction

- [x] 10.1 Add per-mode `autoCompact` config (default true); verify defaults, explicit disable, and that the flag reaches the conversation loop.
- [x] 10.2 Implement compactor producing handoff summaries (selected change, pending tasks, evidence paths, running jobs) over completed exchanges only; verify prefix untouched, pairing intact, visible announcement, and continuation in fixture tests including a long Do run.
- [x] 10.3 Verify disabled-flag behavior still stops visibly with no trimming; document compaction semantics and limits.

## 8. Installer (added per user request, 2026-12-07)

- [x] 8.1 Add `install.sh` (bun install + link `~/.local/bin/buddy`) and optional `buddy [dir]` target-directory startup; verify install and startup against a temp dir, document in README.

## 11. Lightweight TUI session display

- [x] 11.1 Implement collapsible per-job summaries with bounded excerpts; verify headers, terminal-state updates, scrollback intact, and full output still reachable via explicit read and logs.
- [x] 11.2 Plumb provider usage into a live metrics line (tokens in/out, tok/s, elapsed, active jobs) with labeled estimates when usage is absent; verify fixture and live-provider measurements.
- [x] 11.3 Implement plain-text fallback for non-TTY output with identical information; verify piped runs, scrolling, and readability; measure startup latency and benchmark impact, then document.

## 12. Three-color session display

- [x] 12.1 Color interactive output by origin (user white, model light blue, command light gray) with reset after each span; verify TTY-only ANSI and byte-identical piped output with no control sequences.
- [x] 12.2 Verify readability and scrollback in TMUX and common terminals; document the scheme.

## 13. Reliable asynchronous job observations

- [x] 13.1 Track owned job output and terminal events across model rounds; verify a quiet job finishing after 50 ms produces one exit observation without a status tool call or another user prompt.
- [x] 13.2 Queue events during inference and coalesce concurrent jobs' updates with bounded incremental logs; verify no concurrent inference, duplicate terminal notices, or repeated provider calls for unchanged quiet jobs.
- [x] 13.3 Integrate local waits with interrupts, cancellation, shutdown and pending Switch approvals; verify responsive cancellation, no stale PID signals, no command replay, and no lost terminal updates.
- [x] 13.4 Document event delivery and run a controlled multi-round integration test showing a delayed job completes, its output reaches the model, and the model answers without polling.
