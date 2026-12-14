# bash-jobs Specification

## Purpose

Provide one predictable asynchronous command tool with observable process lifecycle and efficient, bounded delivery of command output.

## Requirements

### Requirement: Exactly one asynchronous model tool
Buddy SHALL expose only a tool named bash to both modes. Valid execute calls MUST start bash in the selected working directory and return PID, running state, and log path without waiting for command completion. Tool arguments MUST be validated before spawning; malformed calls and unknown tools MUST NOT execute.

#### Scenario: Long command
- **WHEN** the model submits a valid long-running command
- **THEN** Buddy promptly returns its PID and log path while the command continues asynchronously

#### Scenario: Invalid invocation
- **WHEN** a call names a different tool or contains invalid bash arguments
- **THEN** Buddy returns a tool error without starting a process

### Requirement: Incremental bounded logs
Buddy SHALL redirect each job's stdout and stderr to private local logs, track read offsets, and report bounded output increments with running or terminal status and exit code or signal. It MUST preserve full output on disk until session cleanup, identify omitted output and its log path, and never replay previously delivered bytes during automatic ingestion.

#### Scenario: Large output
- **WHEN** a job produces more output than one delivery allows
- **THEN** Buddy delivers a bounded excerpt, marks omitted content with its log location, and retains the complete output locally

#### Scenario: Completion without new output
- **WHEN** a job terminates after its last bytes were delivered
- **THEN** Buddy still delivers its terminal status exactly once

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

### Requirement: Batch ready work without polling chatter
Buddy SHALL accept multiple bash calls in a completed model response, launch independent jobs without serial completion waits, and coalesce ready log/status updates into one follow-up request. It MUST NOT make inference requests solely to report unchanged running status or reorder dependency-sensitive shell commands.

#### Scenario: Independent commands
- **WHEN** a response requests two independent bash jobs
- **THEN** both start before either needs to finish and their available updates are grouped for the next inference request

#### Scenario: Quiet running job
- **WHEN** a job remains running with no new output or terminal transition
- **THEN** local waiting does not generate repeated provider requests

### Requirement: Deliver asynchronous job events
Buddy SHALL track session-owned jobs across model rounds and deliver newly available bounded output and each terminal state to the agent without requiring model polling. When only quiet jobs remain, Buddy MUST wait locally for meaningful changes rather than issue repeated inference requests.

#### Scenario: Job finishes after the initial snapshot
- **WHEN** a job completes after the initial 50 ms observation
- **THEN** Buddy sends its exit status and new output to the agent without another user prompt or model status call

#### Scenario: Several jobs complete
- **WHEN** independent jobs produce output or complete close together
- **THEN** Buddy coalesces their updates into a follow-up while preserving each job's identity and terminal notification

#### Scenario: Completion during inference
- **WHEN** a job completes while a provider response is streaming
- **THEN** Buddy queues its update and delivers it after the active request without starting a concurrent inference stream

#### Scenario: Cancel while waiting
- **WHEN** the user interrupts or cancels an owned job while Buddy is waiting
- **THEN** Buddy respects the cancellation, reports the terminal state, and remains responsive without replaying commands

### Requirement: Jobs run without auth keys in their environment
Buddy SHALL start shell jobs without auth keys in their environment.

#### Scenario: Job lists its environment
- **WHEN** a job runs `env` or prints its environment
- **THEN** no `OPENCODE_API_KEY` or `UNSLOTH_API_KEY` value appears in its output

#### Scenario: Normal commands still work
- **WHEN** a job runs a command that needs no credentials
- **THEN** it executes normally with the scrubbed environment
