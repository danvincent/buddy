# Spec Delta

## ADDED Requirements

### Requirement: Consistent handoff command vocabulary

Guidance and user-facing text for the handoff SHALL consistently name the two supported paths — the minimal `switch` tool (Propose/Update propose Apply; the user must explicitly approve with yes) and the user's direct `/apply <change>` command (already authorized, no second approval) — and MUST NOT present `/opsx-apply` or a post-`/apply` approval step as part of the flow.

#### Scenario: Propose handoff text names real paths

- **WHEN** Propose or Update explains how to move to implementation
- **THEN** it names the `switch` tool (with its explicit-yes approval) or the user's `/apply <change>` command, and does not reference `/opsx-apply`

#### Scenario: Switch approval remains required

- **WHEN** the model uses the `switch` tool to propose Apply
- **THEN** Buddy still pauses and waits for the user's explicit yes before switching, with no change to this approval boundary
