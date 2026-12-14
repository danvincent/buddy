# Spec Delta

## MODIFIED Requirements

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
