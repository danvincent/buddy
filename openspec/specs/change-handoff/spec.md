# change-handoff Specification

## Purpose

Let the harness hand the model its OpenSpec context at mode-switch time so planning and implementation start immediately instead of after discovery prompts.

## Requirements

### Requirement: Change roster on mode switch
The harness SHALL list OpenSpec changes with progress and recency itself on every `/plan` and `/do` invocation and inject a compact roster into the fresh mode context. It MUST use CLI-reported data rather than assuming paths, and MUST include the selected change's planning state when one is selected.

#### Scenario: Switch with existing changes
- **WHEN** the user issues `/plan` in a repo with in-flight changes
- **THEN** the new mode context lists each change with completed/total tasks and last-modified recency

#### Scenario: Empty change list
- **WHEN** no changes exist
- **THEN** the roster reports empty without error and Plan proceeds normally

### Requirement: One-shot apply handoff
`/apply <change>` (and its `/do` alias) SHALL validate the change exists, record explicit user authorization, switch to Apply, and preload the change's apply instructions (task list, progress, blocked state) so the user's next instruction starts implementation without discovery turns, with no second approval step. `/apply` with no argument and no selected change SHALL list available changes and ask which to apply. When the change's apply state is blocked, Buddy SHALL report the blocker visibly and start no implementation; a blocked handoff MUST NOT be reported as awaiting authorization, because the user already authorized via `/apply`.

#### Scenario: Named change applies immediately
- **WHEN** the user issues `/apply add-auth` (or `/do add-auth`) and the change exists with tasks ready
- **THEN** the mode switches, authorization is recorded, and the task list and progress are preloaded so the next user instruction starts implementation in the first model turn, without a second approval prompt

#### Scenario: Blocked change surfaces immediately
- **WHEN** the selected change's apply state is blocked with missing artifacts
- **THEN** Buddy reports what is missing before any implementation begins and does not report "awaiting authorization"

#### Scenario: Unknown change name
- **WHEN** the named change does not exist
- **THEN** Buddy reports the available changes, leaves the mode unchanged, and executes nothing

### Requirement: Degraded OpenSpec access fails visibly
When the OpenSpec root cannot be resolved or the CLI is missing, the harness MUST report an actionable message, leave the mode unchanged, and never create roots or artifacts as a side effect.

#### Scenario: No OpenSpec root
- **WHEN** the working directory has no OpenSpec root
- **THEN** Buddy explains how to proceed without creating an openspec directory
