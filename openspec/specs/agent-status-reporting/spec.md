# agent-status-reporting Specification

## Purpose

Expose Buddy's live lifecycle state to terminal observers such as herdr through a bounded, privacy-safe status surface that reflects whether the agent is idle, working, waiting on the user, or failed.

## Requirements

### Requirement: Emit agent status to the terminal
Buddy SHALL publish its lifecycle state to the owning terminal using OSC 7501. Records MUST use the wire format and fixed state enum from the scenarios below, and be emitted on every transition. Emission MUST be suppressed when stdout is not a terminal or reporting is disabled; identical consecutive records MUST be deduplicated. The TTY gate MUST live at the injection point in `main.ts`; the reporter writes unconditionally to its injected sink.

#### Scenario: Startup status
- **WHEN** Buddy starts an interactive REPL session attached to a terminal with reporting enabled
- **THEN** the terminal receives the OSC 7501 record with `state=idle` and `app=buddy`

#### Scenario: Piped output stays clean
- **WHEN** stdout is redirected to a pipe or file
- **THEN** Buddy emits no OSC status sequences

#### Scenario: Duplicate working states are suppressed
- **WHEN** one user turn enters provider inference and tool dispatch repeatedly without returning to another state
- **THEN** the terminal sees a single `state=working` record for that contiguous working period, not one per loop iteration

### Requirement: Reflect lifecycle transitions
Buddy SHALL map its lifecycle to states as follows: `working` during inference, tool dispatch, and job waits; `blocked` when it cannot proceed without user input or authorization; `error` when a failure ends a turn without an answer; `idle` at the user prompt; and `done` only at session shutdown. A `blocked` record MUST carry a `kind` and short `msg`; the kind mapping is defined in the scenarios below. The "awaiting authorization" message is reserved for the `switch` tool proposal; a blocked `/apply` handoff is reported via a separate requirement and MUST NOT say "awaiting authorization".

#### Scenario: Inference in progress
- **WHEN** the REPL begins a model request or dispatches tool calls
- **THEN** the terminal sees state `working` before that work starts

#### Scenario: Plan artifacts ready
- **WHEN** a turn completes in plan mode after presenting planning artifacts
- **THEN** the terminal sees state `blocked` with `kind=question` and a message identifying the pending decision

#### Scenario: Waiting for authorization
- **WHEN** a `switch` tool proposal from Propose/Update awaits the user's explicit yes
- **THEN** the terminal sees state `blocked` with `kind=auth` and the fixed approval-waiting message

#### Scenario: Return to prompt
- **WHEN** a turn completes successfully and the prompt is shown again
- **THEN** the terminal sees state `idle`

#### Scenario: Failed turn
- **WHEN** a provider or harness failure prevents the turn from producing an answer
- **THEN** the terminal sees state `error`, and that state remains latched until the next user command or turn begins, so it is not immediately overwritten by `idle`

#### Scenario: Session shutdown
- **WHEN** the session exits via `/exit` or SIGINT
- **THEN** the terminal sees state `done`

### Requirement: Report the OSC 0 title
Buddy SHALL emit an OSC 0 pane title of the form `ESC ] 0 ; buddy (<mode>)<change> BEL` whenever the mode or selected change changes, where `<mode>` is `plan` or `do` and `<change>` is ` change=<name>` when a change is selected and empty otherwise. Title emission MUST be gated on a TTY and config exactly like OSC 7501 emission.

#### Scenario: Mode switch updates the title
- **WHEN** the user switches mode with `/plan` or `/do <change>`
- **THEN** the terminal receives an OSC 0 title reflecting the new mode and selected change

### Requirement: Keep status payloads bounded and private
Every status field Buddy emits MUST be short and MUST NOT contain credentials, prompt content, model output, job output, file paths from user work, or other secrets. Message and title fields MUST be length-capped and truncated as specified below, and model-generated strings MUST never pass through into state or kind.

#### Scenario: No secret leakage
- **WHEN** a turn handles a credential or implements a task that failed
- **THEN** the emitted status contains only the fixed state/app vocabulary and a bounded, non-secret message

#### Scenario: Bounded fields
- **WHEN** a candidate message or title exceeds 240 or 120 characters respectively
- **THEN** Buddy truncates it to the configured maximum before writing the status record

### Requirement: Maintain a private status file
Buddy SHALL maintain a status file at `<buddyHome>/status.json` that mirrors the latest reported state. The file MUST be valid JSON with the fields `state`, `ts`, `mode`, `change`, and `pids`, where `ts` is an ISO 8601 timestamp and `pids` is the list of live job PIDs. It MUST be written atomically (temp file plus rename) with mode 0600 under the private home (mode 0700), MUST contain no secrets, and MUST be updated on the same transitions as terminal status.

#### Scenario: Observer reads current state
- **WHEN** an external app reads the status file during a working turn
- **THEN** it finds valid JSON with `state=working`, the current mode, and the selected change

#### Scenario: No partial writes
- **WHEN** the status file is updated concurrently with a state transition
- **THEN** a reader sees either the previous complete JSON document or the new complete JSON document, never a partial one

### Requirement: Configurable and testable reporting
Buddy SHALL allow a user to disable status reporting via a `status.report` boolean in `~/.buddy/config.json` (default true), loaded and validated by `src/config.ts`. Disabling reporting MUST NOT affect REPL behavior or job execution. Status emission MUST be injectable so tests can assert the exact sequence of records without a real terminal.

#### Scenario: Disabled reporting
- **WHEN** `status.report` is false in configuration
- **THEN** no OSC sequences are written and no status file is created or updated

#### Scenario: Deterministic test sink
- **WHEN** a test supplies an in-memory output sink and drives a turn through working, blocked, and idle states
- **THEN** the sink records the ordered status payloads without needing a TTY

### Requirement: Blocked apply handoff reports a blocker
When the user issues `/apply <change>` (or `/do`) but the change's apply state is blocked, Buddy SHALL emit state `blocked` with a fixed message naming the blocker and indicating no implementation started. It MUST NOT report "awaiting authorization", because the user already authorized via `/apply`.

#### Scenario: Blocked apply handoff
- **WHEN** the user issues `/apply <change>` (or `/do`) and the change's apply state is blocked
- **THEN** the terminal sees state `blocked` with a fixed blocker message and no implementation started, not "awaiting authorization"
