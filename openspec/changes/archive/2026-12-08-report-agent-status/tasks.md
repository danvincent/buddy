# Tasks

## 1. Config plumbing

- [x] 1.1 Add the optional `status.report?: boolean` field to `BuddyConfig` and default it to `true` in `DEFAULT_CONFIG`; verify `tests/config.test.ts` passes and that an existing config without the field still loads with reporting on.
- [x] 1.2 Update `validateConfig` to accept `status.report` (reject non-boolean values) and document the field in README's config section; verify a config with `status.report: false` loads and a config with a non-boolean value is rejected by a new test in `tests/config.test.ts`.

## 2. Status reporter core

- [x] 2.1 Create `src/status.ts` exporting the `AgentState` enum (`idle|working|blocked|error|done`) and a `StatusReporter` that renders `ESC ] 7501 ; state=<word>:app=buddy BEL` through an injected `(text: string) => void` sink, emitting only on a change of state or extras (`kind`/`msg`/`title`); verify `tests/status.test.ts` asserts the exact bytes and that repeated identical reports emit nothing.
- [x] 2.2 Add OSC 0 title rendering (`ESC ] 0 ; <title> BEL`) that fires only when the title changes, with title capped at 120 chars and msg at 240; verify tests assert the title sequence on a mode/change switch and that overlong values are truncated before writing.
- [x] 2.3 Sanitize every payload: build `msg`/`title` only from fixed vocabulary plus mode/change/error kind, and pass all dynamic strings through `redactSecrets`; verify a test feeding a credential and a prompt string into report extras asserts neither appears in the sink output.

## 3. Private status file

- [x] 3.1 Implement an atomic `status.json` writer in `src/status.ts` (temp file in `~/.buddy` + rename, mode 0600) containing `state`, `ts` (ISO 8601), `mode`, `change` (nullable), `pids`, and optional `kind`/`msg`; verify a test asserts valid JSON, 0600 mode, and the full field shape.
- [x] 3.2 Wire the file write into every reporter emission so the file mirrors the last terminal record; verify a concurrency test reads only whole documents (no partial JSON) across rapid transitions.

## 4. Lifecycle instrumentation

- [x] 4.1 Add a reporter to `ReplOpts` and emit `working` at the start of each model request/tool dispatch in `Repl.turn()`, relying on dedupe to keep one record across the agentic loop; verify a test with an in-memory sink drives a multi-iteration turn and sees `working` once.
- [x] 4.2 Emit `blocked` with `kind=question` and a generic `msg` when a plan-mode turn completes with artifacts for user review; verify a test asserts `state=blocked kind=question` on that stop and that no prompt text enters `msg`.
- [x] 4.3 Emit `blocked` with `kind=auth` and a generic "awaiting authorization" `msg` when `/do` requires explicit user authorization; verify a test asserting the exact record on the `/do` gate.
- [x] 4.4 Emit `error` with a redacted `msg` when a turn-ending provider or harness failure prevents an answer, and latch it until the next user command/turn; verify tests assert `error` is not immediately overwritten by `idle` on the same turn.
- [x] 4.5 Emit `idle` when control returns to the prompt on a normal turn, and emit `done` on shutdown (`/exit`, SIGINT); verify tests assert `working`→`idle` ordering for a normal turn and a `done` record at shutdown.
- [x] 4.6 Emit a mode/change update (OSC 0 title + status-file fields) on `/plan` and `/do` switches; verify a test asserts the mode/change fields in the file and the title after a switch.

## 5. Main wiring, gating, and docs

- [x] 5.1 In `src/main.ts`, construct `StatusReporter` with a sink that writes to `process.stdout` only when `process.stdout.isTTY` and `status.report` is enabled, and inject an in-memory sink in tests; verify a test with a non-TTY sink asserts zero OSC bytes emitted.
- [x] 5.2 When reporting is disabled, ensure no OSC sequences and no status file writes occur while REPL behavior stays unchanged; verify a test asserts no sink output and no status file created.
- [x] 5.3 Document the OSC 7501 and OSC 0 protocols, the status file shape, and `status.report` in README and `docs/protocols.md`; verify the documented sequence matches `tests/status.test.ts` exactly.

## 6. Integration verification

- [x] 6.1 Run the full test suite (`bun test`) and `openspec validate --change report-agent-status`; verify all tests pass and the change validates.
- [ ] 6.2 Manually verify in a herdr session that working/blocked/idle/done transitions appear in herdr's agent UI and Inbox, and that piped output contains no OSC bytes; verify by observing a live turn and a piped run.
