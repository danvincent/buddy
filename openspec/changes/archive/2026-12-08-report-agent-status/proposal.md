# Proposal: Report agent status for herdr observers

## Why

Buddy runs as a full-screen REPL inside a herdr pane, but it exposes no machine-readable lifecycle state: herdr and apps like the Command Center layout can only scrape Buddy's text screen, so they cannot tell whether Buddy is working, waiting on the user, or idle. Herdr's native agent-observation channel is the OSC 7501 terminal status protocol (`idle|working|done|blocked|error`); Buddy emits no escape sequences today. This change gives observers a bounded, privacy-safe status surface without changing how Buddy reasons or executes jobs.

## What Changes

- Add a small status reporter that writes OSC 7501 records (`state=...:app=buddy`) to the REPL output sink at lifecycle transitions, plus an OSC 0 title carrying the current mode and selected change when either changes.
- Map Buddy's existing internal states onto herdr's vocabulary: `working` during inference/tool dispatch/job waits, `blocked` (with `kind=question|permission` and a short `msg`) when a Plan turn completes or Do needs explicit authorization, `error` on a turn-ending provider failure (latched until the next user action), `idle` on return to the prompt after a Do-mode turn or explicit command, and `done` at session shutdown.
- Atomically mirror the latest status into a private `~/.buddy/status.json` (0600) for file-based observers: state, ISO-8601 timestamp, mode, selected change, and live job PIDs. No prompts, credentials, job output, or full questions are written.
- Gate terminal emission on an interactive TTY at the injection point plus a config toggle (`status.report`, default on); piped output and log files stay free of escape sequences.
- Document the protocol and the config field in README and `docs/protocols.md`; add tests that assert the exact emitted sequence at each transition, TTY/piped behavior, dedupe, and absence of secrets or model context in status fields.

## Capabilities

### New Capabilities
- `agent-status-reporting`: Publishes Buddy's REPL lifecycle state to external observers through a bounded terminal status protocol and a private status file, with privacy limits and safe defaults.

### Modified Capabilities
<!-- None: no main spec exists yet, and the bash-jobs/provider/guidance deltas in add-buddy-repl are unchanged. -->

## Impact

- Code: new `src/status.ts`; small hooks in `src/repl.ts` (turn start/end, mode switch, `/do` gate, job waits, provider errors) and `src/main.ts` (TTY detection, wiring the output sink and shutdown).
- Config: optional `status.report` boolean in `~/.buddy/config.json` (default true), loaded and validated by `src/config.ts`.
- State file: new `~/.buddy/status.json`, written atomically with mode 0600.
- Docs/tests: README, `docs/protocols.md`, and a new `tests/status.test.ts`.
- External: herdr detects Buddy as an agent via OSC 7501; no herdr or plugin code is modified.
