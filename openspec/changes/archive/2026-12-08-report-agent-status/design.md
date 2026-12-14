# Design

## Context

See proposal.md for motivation and specs/agent-status-reporting/spec.md for the behavior contract. Buddy currently writes only plain text to stdout through `ReplOpts.onOutput` in `src/repl.ts`; there are no escape sequences and no state is exported. Herdr, a terminal multiplexer with an agent-status plugin system, discovers agent state through the OSC 7501 terminal protocol (`\x1b]7501;state=<word>:app=<name>\x07`, optionally with OSC 0 for the pane title). Herdr plugins consume those records via the `agents()` API and `hc` CLI, turning `blocked` agents into "needs you" inbox items and `done` agents into review items. Buddy's internal states (mode plan/do, selected change, job lifecycle in `src/jobs.ts`, and the agentic turn loop) exist but are private.

Constraints: Buddy targets Linux/Bun, keeps a private `~/.buddy` home (0700, files 0600), and treats stdout as the only output channel. Herdr interprets the state words literally; Buddy must use exactly `idle`, `working`, `blocked`, `error`, or `done`.

## Goals / Non-Goals

**Goals:**
- Publish Buddy's lifecycle state on every transition via OSC 7501, with `app=buddy`.
- Mirror the same state into a private, atomically-written JSON status file for file-based observers.
- Map real Buddy events (turn start/end, user-authorization need, unrecoverable provider failure, shutdown) to the five herdr state words.
- Keep secrets, prompts, and job output out of all published state; bound every published field.
- Make emission injectable and gate it on TTY plus configuration so pipes, files, and logs stay clean.

**Non-Goals:**
- No herdr plugin, app-layout, or `~/.config/herdr-app` changes — herdr consumes the terminal protocol natively.
- No new tool, provider, or conversation-loop behavior; the bash tool and agentic loop are unchanged.
- No screen-scraping compatibility layer, no periodic polling from herdr, and no socket/HTTP server.
- No guarantee that terminal emulators other than herdr interpret OSC 7501; unrecognized sequences are harmless.

## Decisions

### 1. One status reporter behind an injected sink

Add a small `StatusReporter` module that owns the current state and exposes `report(state, extras?)`. It renders the OSC 7501 record (plus OSC 0 title when the mode or selected change changes) and writes through an output function supplied at construction. `main.ts` injects `process.stdout.write` gated on `process.stdout.isTTY`; tests inject an in-memory sink. The reporter itself writes unconditionally to whatever sink it is given — the TTY gate lives only at the injection point. A `status.report` config field (default true) can disable emission entirely; `src/config.ts` validates it as a boolean. Rationale: a single choke point makes ordering, suppression, dedupe, and testing trivial; alternatives — scattering writes across modules or reaching into herdr's API — would couple Buddy to herdr internals and leak into model context.

### 2. State mapping tied to existing lifecycle events

Emit `working` when a turn begins inference or dispatches jobs, and keep it through coalesced job waits. Emit `blocked` with `kind=question` when a successful turn ends in `plan` mode — the observable proxy for "planning artifacts have been presented and the user must direct the next step" — or `kind=permission` when `/do` authorization is required. Emit `error` for provider failures that abort a turn (auth/model/rate/network) with a redacted `msg`; latch it at the prompt so it is not immediately overwritten, and clear it when the user starts the next turn or command. Emit `idle` when a successful turn in `do` mode, or an explicit user command, returns control to the prompt. Emit `done` only at session shutdown (`/exit`, SIGINT). Suppress consecutive records whose state and payload are identical, so a multi-round turn emits one `working` record rather than one per inference round. Rationale: herdr's Inbox keys on `blocked` and `done`, so reserving `done` for shutdown avoids falsely marking every answer as finished work; latching `error` makes failures observable instead of flashing for a single frame; the spec's scenarios encode this.

### 3. Private status file mirroring the terminal state

Write `<home>/status.json` atomically (temp file + rename, 0600) on each published transition, containing `state`, `timestamp` (ISO 8601 UTC), `mode`, `change` (selected change name or null), and `pids` (live job PIDs). Atomically replacing the file guarantees readers never see partial JSON. Rationale: file-based observers and debugging benefit from a durable, inspectable surface, matching the pattern herdr plugins use for shared state; the terminal protocol alone is ephemeral. The file lives under `~/.buddy`, never under the repo, and contains no prompt or log bytes.

### 4. Bounded, sanitized payloads

`title` is capped at 120 chars and `msg` at 240 chars, built only from fixed vocabulary plus non-sensitive metadata (mode, change name, error kind). No credentials, prompt text, tool arguments, or job log bytes ever enter status records or the status file. `kind` is set only for `blocked` and only from `question|permission`: `question` for the Plan-turn completion, `permission` for the `/do` authorization gate. Provider auth failures are `error` states, not `blocked/kind=auth`. Rationale: stdout records can be captured by any process reading the pane, so the status channel must be treated as observer-visible.

## Risks / Trade-offs

- [OSC 7501 is herdr-specific and unstandardized] → It is emitted as a control sequence that other terminals ignore; a config toggle disables it entirely.
- [Status file write on every transition adds I/O] → Transitions are infrequent (per turn, not per token) and deduped; writes are small and atomic, and disabled when reporting is off.
- [Blocked classification could be wrong (e.g. a normal Plan stop marked blocked)] → Use only explicit, well-defined stop points; keep `msg` generic ("awaiting authorization" / "plan ready") rather than guessing user intent.
- [Escape sequences could corrupt logs if stdout is redirected] → Gate on `isTTY` at the injection point and inject the sink; tests assert no bytes are written for a non-TTY sink.
- [Terminal state words are interpreted literally] → Validate state values against the fixed enum before rendering; never pass through model-generated strings.
- [Latched error could mask a quick recovery] → The next user action always transitions out of `error`, so no stale state survives into a new turn.

## Migration Plan

1. Add the status reporter module and unit tests with an in-memory sink (no behavior change yet).
2. Wire reporter calls into `main.ts` output gating and config loading.
3. Instrument `repl.ts` lifecycle points (turn start/end, Plan-stop, `/do` authorization need, provider error, shutdown).
4. Add the status-file writer tests and the config-disable tests.
5. Verify manually in a herdr session: working/blocked/idle transitions appear in herdr's agent UI and Inbox; verify piped output contains no OSC bytes.
6. Rollback: set `status.report=false` in config to disable emission; no schema or state migration needed.

## Open Questions

None — the default decisions (both surfaces, TTY-gated with config toggle, `idle` at prompt after success with `done` only at shutdown) were selected by the user; the remaining detail choices (config key, `kind` set, dedupe, error latching, field caps) are recorded in the decisions above.
