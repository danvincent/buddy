# minimal-display Specification

## Purpose

Provide an opt-in minimal screen mode that reduces a working session to timestamped tool-call and token-usage lines, hiding streamed model prose while keeping full model history intact.

## Requirements

### Requirement: Minimal display config flag
Buddy SHALL accept an optional top-level `display.mode` config value of `default` or `minimal`. Absent or `default` MUST preserve existing screen output; any other value, including a non-string, MUST fail config validation before inference with an error naming the valid values.

#### Scenario: Minimal mode enabled
- **WHEN** config sets `display.mode` to `minimal`
- **THEN** minimal screen-output rules apply for the session

#### Scenario: Invalid mode
- **WHEN** config sets `display.mode` to an unsupported value or non-string
- **THEN** Buddy rejects the config before inference with an error naming `default` and `minimal`

#### Scenario: Flag absent
- **WHEN** config omits `display`
- **THEN** Buddy uses `default` screen output unchanged

### Requirement: Hidden thinking in minimal mode
When `display.mode` is `minimal`, Buddy SHALL NOT write streamed model prose to the screen. The complete assistant text MUST still be stored in model history and returned as the turn result.

#### Scenario: Model streams a long answer
- **WHEN** a model turn emits prose in minimal mode
- **THEN** no prose appears on screen, but the full text is present in history and the turn result

### Requirement: Timestamped tool-call lines in minimal mode
When `display.mode` is `minimal`, Buddy SHALL print one concise line per tool call with a timestamp and a tool label instead of a job summary block with excerpt and log path. A `bash` call MUST be classified by operation: `execute` as `edit` when the command is classified as a write, otherwise `run`; `status`/`read`/`cancel` as `read`; a `switch` call as `switch`. Classification MUST be heuristic and MUST NOT execute the command. The `=>` sequence MUST NOT count as a write redirect.

#### Scenario: Bash read classified
- **WHEN** a `bash` `read` call occurs in minimal mode
- **THEN** one line with a timestamp and `bash read` label is shown with no output body

#### Scenario: Bash execute classified as edit or run
- **WHEN** a `bash` `execute` call occurs in minimal mode
- **THEN** one timestamped line labeled `edit` or `run` is shown based on whether the command is classified as writing files

#### Scenario: Switch call
- **WHEN** a `switch` tool call occurs in minimal mode
- **THEN** one timestamped line labeled `switch` is shown, and the existing approval prompt remains intact

#### Scenario: No job excerpt
- **WHEN** a job produces output in minimal mode
- **THEN** Buddy does not print the job excerpt, omission footer, or log path on screen

#### Scenario: Arrow function is not a write
- **WHEN** a `bash` `execute` command contains `=>` and no write indicator
- **THEN** the line is labeled `run`, not `edit`

### Requirement: Timestamped token-usage lines in minimal mode
When `display.mode` is `minimal`, Buddy SHALL print one concise token-usage line per round with a timestamp, using provider-reported input/output usage when supplied and clearly labeled estimates otherwise. The verbose default metrics line MUST NOT be shown.

#### Scenario: Provider reports usage
- **WHEN** a round completes with provider usage in minimal mode
- **THEN** one timestamped line shows input and output tokens without an estimate label

#### Scenario: Usage estimated
- **WHEN** a round completes without provider usage in minimal mode
- **THEN** one timestamped line shows input and output tokens marked as estimates

### Requirement: Minimal mode preserves non-screen behavior
`display.mode: minimal` SHALL affect only on-screen session output. The input prompt, status reporting (OSC sequences and status file), error and harness notices, switch-approval flow, model-visible tools, system prompts, and agent authorization boundaries MUST remain unchanged. Piped (non-TTY) output MUST follow the same minimal content rules in plain text without ANSI sequences.

#### Scenario: Status reporting unaffected
- **WHEN** minimal mode is active
- **THEN** status records and terminal sequences remain identical to default mode

#### Scenario: Piped minimal output
- **WHEN** stdout is not a TTY and minimal mode is enabled
- **THEN** output contains only timestamped tool and token lines in plain text with no escape sequences

#### Scenario: Critical notices still shown
- **WHEN** an error, harness notice, or switch-approval prompt occurs in minimal mode
- **THEN** that notice remains visible on screen
