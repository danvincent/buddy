# repl-display Specification

## Purpose

Give Buddy a readable live session display that keeps tool output manageable and surfaces cost and progress while it works.

## Requirements

### Requirement: Collapsible tool output
Buddy SHALL render each bash job as one summary line (operation, PID, state, line count) with its body collapsed by default in interactive mode. The full body MUST remain available through the existing explicit read path and on-disk logs. Display MUST never rewrite already-printed lines.

#### Scenario: Long job output
- **WHEN** a job produces more output than the visible budget
- **THEN** the session shows its summary line plus a bounded excerpt and the log path, and the rest stays available on demand

#### Scenario: Job completes later
- **WHEN** a collapsed job terminates after its last delivered bytes
- **THEN** its summary line updates to the terminal state exactly once

### Requirement: Live session metrics
Buddy SHALL show per-turn tokens in and out, tokens per second, elapsed time, and active job count, using provider-reported usage when supplied and conservative estimates otherwise. Metrics MUST be visible without opening another view.

#### Scenario: Tokens reported by provider
- **WHEN** the provider returns usage for a completed request
- **THEN** the session displays those input/output totals with the measured rate

#### Scenario: Usage not reported
- **WHEN** the provider supplies no usage
- **THEN** Buddy displays estimated tokens labeled as estimates

### Requirement: Scroll-safe interactive display with plain fallback
Buddy SHALL own the input line and scroll region such that responses, tool output, and metrics remain readable and scrollback intact. When stdout is not a TTY, Buddy MUST fall back to plain sequential text with no control sequences.

#### Scenario: Piped output
- **WHEN** stdout is redirected to a file or pipe
- **THEN** the session emits plain text with no cursor movement and identical information

### Requirement: Three-color interactive display
Buddy SHALL color interactive output by origin: user text white, model text light blue, command (tool) text light gray, resetting after each span. ANSI color MUST be emitted only when stdout is a TTY; piped output MUST carry identical information with zero control sequences.

#### Scenario: Colored interactive session
- **WHEN** stdout is a TTY
- **THEN** user lines render white, model text light blue, and job summaries, excerpts, and metrics light gray

#### Scenario: Piped output has no color
- **WHEN** stdout is redirected to a file or pipe
- **THEN** the same lines render with no ANSI codes and no lost information
