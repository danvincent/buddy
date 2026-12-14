# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Blocked apply handoff reports a blocker

When the user issues `/apply <change>` (or `/do`) but the change's apply state is blocked, Buddy SHALL emit state `blocked` with a fixed message naming the blocker and indicating no implementation started. It MUST NOT report "awaiting authorization", because the user already authorized via `/apply`.

#### Scenario: Blocked apply handoff
- **WHEN** the user issues `/apply <change>` (or `/do`) and the change's apply state is blocked
- **THEN** the terminal sees state `blocked` with a fixed blocker message and no implementation started, not "awaiting authorization"
