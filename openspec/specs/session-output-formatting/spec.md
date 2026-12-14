# session-output-formatting Specification

## Purpose

Define the on-screen presentation of Buddy's REPL session so each turn is readable at a glance: assistant answers are visually dominant, supporting output is compact, and a consistent blank-line rhythm separates every visible item in both display modes.

## Requirements

### Requirement: One blank line between output blocks

Buddy SHALL present each visible session item as a discrete block, with exactly one blank line contributed between consecutive blocks in both `default` and `minimal` modes, on TTY and piped streams, including the prompt after a turn. A separator MUST NOT contribute two or more blank lines; blank lines within an assistant answer are preserved.

#### Scenario: Mixed turn output is evenly spaced
- **GIVEN** a TTY session in `default` mode and a turn that streams assistant text, runs a bash job, and prints a token line
- **WHEN** the turn is rendered on screen
- **THEN** each of the three items appears as a separate block with exactly one empty line between it and the next

#### Scenario: Spacing applies in minimal mode
- **GIVEN** a TTY session in `minimal` mode
- **WHEN** several tool and token lines are emitted in one turn
- **THEN** one blank line separates each line and no line is joined to the next without a blank line

#### Scenario: Prompt after a turn
- **GIVEN** a completed turn on a TTY
- **WHEN** the input prompt is displayed again
- **THEN** exactly one blank line separates the last output block from the prompt, with no double carriage-return padding

### Requirement: Assistant text is the most prominent output

On a TTY, assistant text rendered on screen SHALL be visually more prominent than supporting output: it uses the model color and full markdown treatment, while job summaries, tool/token lines, metrics, and harness notices use dimmer styling. Prominence MUST NOT hide supporting output, and MUST NOT affect stored history, the turn result, or piped bytes.

#### Scenario: Answer dominates a tool-heavy turn
- **GIVEN** a TTY turn with a final assistant answer plus three tool lines and a job summary
- **WHEN** the screen output is produced
- **THEN** the answer block carries the model color and markdown styling and the supporting lines are dimmer

#### Scenario: Prominence is screen-only
- **GIVEN** the same turn on a non-TTY stream
- **WHEN** output is captured
- **THEN** the text content is identical and no ANSI color or styling codes appear

### Requirement: Rolled-up, subdued job output

On a TTY, Buddy SHALL render bash job output as a compact roll-up — a single summary line with state, line/byte counts, log path and `bash read` hint — rather than a visible multi-line excerpt. The full output MUST remain available in the private log and through `bash read`, and MUST remain in the model-visible history and turn result exactly as before. This changes on-screen presentation only and does not alter job execution, log ingestion, or status reporting.

#### Scenario: Noisy job stays compact
- **GIVEN** a job producing more than the visible excerpt budget on a TTY
- **WHEN** its observation is rendered
- **THEN** the screen shows one compact roll-up block and no job output body lines

#### Scenario: Full output still reachable
- **GIVEN** the rolled-up job block from the previous scenario
- **WHEN** the user inspects the log path or runs `bash read <pid>`
- **THEN** the complete output is available, and history/turn result still contain the `[jobs]` observation with full text

#### Scenario: Critical terminal states remain visible
- **GIVEN** a job that exits non-zero or is cancelled
- **WHEN** its roll-up is rendered
- **THEN** the summary line still shows its terminal state and exit information

### Requirement: Simple markdown formatting of assistant text

On a TTY, Buddy SHALL apply bounded, deterministic formatting to assistant text rendered on screen: headings, bold, italic, inline code, fenced code blocks, and bullet or numbered lists MUST be visually distinct. Formatting MUST be a pure render of the original text and MUST NOT execute content or alter stored text. Piped output MUST remain plain text with no ANSI.

#### Scenario: Common markdown renders distinctly
- **GIVEN** assistant text containing a heading, `**bold**`, `*italic*`, backtick inline code, a bullet list and a fenced code block
- **WHEN** it is rendered on a TTY
- **THEN** each construct is visually distinct and the words and code content are preserved

#### Scenario: Model cannot inject control sequences
- **GIVEN** assistant text containing a literal ESC byte, ANSI escape sequence, or shell command
- **WHEN** it is rendered
- **THEN** the text is emitted as inert characters with no interpreted escape or execution, and history keeps the original text

#### Scenario: Plain and piped output unchanged
- **GIVEN** the same markdown text in `plain` prompt style and on a non-TTY stream
- **WHEN** output is captured
- **THEN** it is byte-identical to the raw assistant text with no styling codes

### Requirement: Screen-only change with stable information contract

This presentation change SHALL affect only on-screen session output. The input prompt bytes, agent status reporting (OSC 7501, OSC 0 and `status.json`), model-visible tools, system and agent prompts, authorization boundaries, config schema, and `minimal` mode's hidden-thinking rule MUST remain unchanged. On a non-TTY stream, the same information as a TTY session MUST be emitted in plain sequential text with no control sequences.

#### Scenario: Status and prompt unchanged
- **GIVEN** styled output enabled
- **WHEN** a turn runs and ends
- **THEN** status records, status file contents, and the prompt string are unchanged from before this change

#### Scenario: Piped output keeps information
- **GIVEN** stdout is redirected
- **WHEN** a turn produces assistant text, a job roll-up and a token line
- **THEN** the captured text contains the same words, counts and log path as the TTY session, with the same one-blank-line block separators and no ANSI escapes
