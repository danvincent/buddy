# Spec Delta

## ADDED Requirements

### Requirement: Agent guidance names real Buddy commands

Agent prompts and discoverable OPSX skill files SHALL reference Buddy's real commands (`/explore`, `/propose`, `/update`, `/apply`, `/plan`, `/do`), not non-existent `/opsx-*` commands. Handoff guidance SHALL name the `switch` tool (explicit yes) or `/apply <change>` (already authorized), with no second approval after `/apply`.

#### Scenario: Prompts reference real commands

- **WHEN** the shipped Propose, Update, or Explore prompt is composed for a request
- **THEN** its handoff instructions name `/apply` or the `switch` tool and contain no `/opsx-apply` reference

#### Scenario: Discoverable skills reference real commands

- **WHEN** the model reads a discoverable OPSX skill file for proposing, applying, updating, or exploring
- **THEN** handoff/command references name real Buddy commands and not `/opsx-apply` or other `/opsx-*` workflow commands

#### Scenario: No second approval instruction

- **WHEN** guidance describes what happens after the user runs `/apply <change>`
- **THEN** it states the command is the authorization and does not tell the model to wait for another approval
