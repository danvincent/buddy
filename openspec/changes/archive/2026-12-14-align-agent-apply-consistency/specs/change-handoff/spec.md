# Spec Delta

## MODIFIED Requirements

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
