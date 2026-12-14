# opsx-agent-workflow Specification

## Purpose

Provide distinct OPSX-oriented agents while preserving existing user configuration and explicit workflow boundaries.

## Requirements

### Requirement: Four selectable OPSX agents
Buddy SHALL provide exactly four prompt-based agents: Explore, Propose, Update, and Apply. It SHALL start in Propose and support `/explore`, `/propose`, `/update`, and `/apply`, plus `/plan` and `/do` as aliases for Propose and Apply. Switching agents MUST preserve the selected change and refuse while owned jobs are running.

#### Scenario: Explicit selection
- **WHEN** a user issues `/update my-change` with no active jobs
- **THEN** Buddy selects Update, selects that change, and uses the Update prompt and configured model

#### Scenario: Legacy command
- **WHEN** a user issues `/do my-change`
- **THEN** Buddy treats it as an explicit `/apply my-change` authorization and retains the change handoff behavior

### Requirement: Agent-specific OPSX boundaries
Explore SHALL investigate without implementing code and MUST require explicit confirmation before writing planning artifacts. Propose SHALL create planning artifacts only; Update SHALL revise existing planning artifacts only after user confirmation; Apply SHALL implement only an explicitly authorized change. Each SHALL follow current OpenSpec CLI instructions, returned paths, selected store, and blocked states.

#### Scenario: Explore investigates
- **WHEN** a user asks Explore to investigate a problem
- **THEN** it may inspect relevant files and discuss findings, but does not edit code and does not write planning artifacts without explicit confirmation

#### Scenario: Proposal requests implementation
- **WHEN** a user asks Propose to build a feature
- **THEN** Propose presents the planning artifacts and stops without implementing code

#### Scenario: Update revisions
- **WHEN** Update proposes artifact revisions
- **THEN** it waits for user confirmation before writing and does not edit implementation code

#### Scenario: Blocked apply
- **WHEN** Apply receives a blocked state from OpenSpec
- **THEN** Buddy reports the blocker and performs no implementation

### Requirement: Shared and agent-specific prompts
Buddy SHALL compose the shared system prompt with only the selected agent's workflow prompt for each request. Shared tool, safety and approval rules MUST apply to every agent; switching agents MUST NOT duplicate the shared instructions.

#### Scenario: Switch agents
- **WHEN** the user switches from Explore to Propose
- **THEN** Buddy replaces the agent-specific instructions while retaining one copy of the shared rules

### Requirement: Preserve existing configuration and user guidance
Buddy SHALL keep existing Plan/Do configuration and legacy Plan/Do prompt files unchanged. The shared `~/.buddy/system.md` and built-in agent prompts under `~/.buddy/agents/` are generated assets and are rebuilt from canonical definitions on every startup (superseded by `fix-agent-prompt-migration`); user-authored customization is kept in `~/.buddy/agents/<id>.local.md` files, never overwritten. Existing Plan model selection SHALL serve Explore, Propose and Update; existing Do selection SHALL serve Apply unless explicitly configured otherwise.

#### Scenario: Upgrade with customized prompts
- **WHEN** an existing installation starts after upgrade
- **THEN** its config and legacy Plan/Do files remain unchanged; built-in prompts are regenerated clean, and genuinely custom legacy lines are seeded once into the corresponding `.local.md` guidance files

#### Scenario: Existing new agent prompt
- **WHEN** a built-in agent prompt already exists in the agents directory
- **THEN** it is regenerated from its canonical definition unless the user explicitly opts out via `userOwnedPrompts`; a user-authored `.local.md` guidance file is always preserved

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
