# Spec Delta

## Purpose

Let planning agents request a safe handoff to implementation without transferring user authorization to model output.

## ADDED Requirements

### Requirement: Model-proposed handoff
Buddy SHALL expose `bash` and a minimal `switch` tool. Propose and Update MAY use `switch` only to propose Apply for a named change. Buddy MUST validate the call and present the target change to the user; receiving the call MUST NOT itself switch agents or start implementation.

#### Scenario: Proposal of Apply
- **WHEN** Propose sends a valid switch request to Apply for `add-auth`
- **THEN** Buddy shows the proposed agent and change, pauses the agent loop, and waits for user approval

#### Scenario: Invalid request
- **WHEN** a switch request has an unknown target, malformed arguments, or originates from Explore or Apply
- **THEN** Buddy returns a tool error and does not change agents or execute implementation

### Requirement: User-controlled approval
Buddy SHALL require an explicit user response to each proposed switch. Approval MUST authorize only the displayed change; rejection, cancellation, EOF, interruption, or a new selection MUST clear the proposal without entering Apply.

#### Scenario: Approval
- **WHEN** the user explicitly approves the displayed Apply request
- **THEN** Buddy rechecks readiness and starts Apply for the displayed change without requiring a second instruction

#### Scenario: Rejection
- **WHEN** the user rejects the proposed switch
- **THEN** Buddy stays in the current agent and executes no implementation

### Requirement: Revalidate handoff before execution
Buddy SHALL refresh OpenSpec context and apply instructions after approval and before starting Apply. It MUST stop visibly on missing or ambiguous change, blocked or invalid state, CLI failure, changed root/store, or active jobs; it MUST NOT carry approval to a different target.

#### Scenario: Change becomes blocked
- **WHEN** the user approves a proposal but refreshed apply instructions report blocked
- **THEN** Buddy reports the blocker and does not start implementation

#### Scenario: Active job during handoff
- **WHEN** a switch is approved while a session-owned job is still running
- **THEN** Buddy refuses the transition until the user resolves the active job and explicitly approves a fresh proposal

### Requirement: Complete and ordered tool calls
Buddy MUST assemble complete tool calls before dispatch, preserve each call's provider ID and corresponding result, and reject partial or unknown calls without executing them. When a batch includes a switch request, Buddy MUST pause for approval before any subsequent model continuation.

#### Scenario: Mixed tool calls
- **WHEN** a completed response contains a bash call and a switch proposal
- **THEN** Buddy reports the results with their matching call IDs, waits for owned jobs to finish, and asks for user approval before any agent change
