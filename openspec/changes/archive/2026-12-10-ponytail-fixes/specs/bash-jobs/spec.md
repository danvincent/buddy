# Spec Delta

## MODIFIED Requirements

### Requirement: Safe job cancellation and shutdown
Buddy SHALL support status, log reads, and cancellation through the same bash tool for session-owned jobs. Cancellation and REPL shutdown MUST terminate owned process groups, reap children, and report cancellation without signaling unrelated or reused PIDs. Spawn failures MUST return errors rather than fabricated jobs. A repeat cancel for a job with a cancellation already in flight MUST return the same terminal state instead of waiting on an event that already fired.

#### Scenario: Cancel child pipeline
- **WHEN** the user cancels an active session-owned job with subprocesses
- **THEN** Buddy terminates its process group and records a terminal cancelled state

#### Scenario: Unknown or stale PID
- **WHEN** a request targets an unknown PID or a completed job
- **THEN** Buddy reports the actual known state or an unknown-job error without signaling a new process using that PID

#### Scenario: Repeated cancel while first cancel is in flight
- **WHEN** the user cancels the same running job twice in quick succession
- **THEN** both cancels return a terminal cancelled state and neither hangs

## ADDED Requirements

### Requirement: Jobs run without auth keys in their environment
Buddy SHALL start shell jobs without auth keys in their environment.

#### Scenario: Job lists its environment
- **WHEN** a job runs `env` or prints its environment
- **THEN** no `OPENCODE_API_KEY` or `UNSLOTH_API_KEY` value appears in its output

#### Scenario: Normal commands still work
- **WHEN** a job runs a command that needs no credentials
- **THEN** it executes normally with the scrubbed environment
