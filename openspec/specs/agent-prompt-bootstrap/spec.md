# agent-prompt-bootstrap Specification

## Purpose

Defines how Buddy owns and regenerates its built-in shared and agent prompts on rebuild, keeps user customization separate and durable, and prevents legacy Plan/Do instructions from contaminating the four OpenSpec agents.

## Requirements

### Requirement: Built-in prompts regenerated on rebuild
On every startup or rebuild Buddy SHALL regenerate the built-in shared prompt and all four built-in agent prompts (Explore, Propose, Update, Apply) from canonical definitions, overwriting any previous content for those files. Regenerated files MUST carry private permissions. A user MAY opt out of overwriting a specific built-in agent prompt via explicit configuration; in that case Buddy preserves it and reports that a customized built-in prompt is in use.

#### Scenario: Contaminated prompt repaired on startup
- **WHEN** an upgraded installation starts with a built-in agent prompt containing "You are Plan" or "You are Do" text
- **THEN** Buddy rewrites that built-in agent prompt from its canonical agent definition before the first model request

#### Scenario: User-modified built-in prompt replaced
- **WHEN** a built-in shared or agent prompt has been edited or deleted and no opt-out is configured
- **THEN** Buddy restores the canonical content with private permissions on the next startup

#### Scenario: Explicit opt-out preserved
- **WHEN** configuration marks a built-in agent prompt as user-owned and the file has custom content
- **THEN** Buddy leaves that file unchanged and reports that the customized built-in prompt is in use

### Requirement: Agent prompts announce the distinct agent identity
Each generated agent prompt MUST identify only its own agent (Explore, Propose, Update, or Apply) and MUST NOT contain legacy mode identities ("You are Plan"/"You are Do"), legacy single-tool instructions, or legacy `/do`-only authorization text. The shared prompt MUST hold tool, safety, and approval rules; each agent prompt MUST hold only that agent's workflow boundary.

#### Scenario: Propose prompt identity
- **WHEN** a fresh Propose prompt is generated and loaded
- **THEN** it identifies the agent as Propose and contains no "You are Plan", "You are Do", or "exactly one tool" text

#### Scenario: Apply prompt identity
- **WHEN** a fresh Apply prompt is generated and loaded
- **THEN** it identifies the agent as Apply and contains no "You are Do" or "exactly one tool" text

#### Scenario: Shared rules single copy
- **WHEN** Buddy composes a request for any agent
- **THEN** the shared tool, safety, and approval rules appear once and the agent-specific instructions describe only that agent

### Requirement: User guidance kept separate and preserved
Buddy SHALL keep user-authored customization in dedicated per-agent guidance files (`~/.buddy/agents/<id>.local.md`) that are never overwritten and are appended beneath the controlling built-in rules.

#### Scenario: Local guidance survives rebuild
- **WHEN** a local guidance file has custom content and Buddy rebuilds the built-in prompts
- **THEN** the local file is unchanged and its content appears after the canonical agent prompt in composed requests

### Requirement: Legacy files not copied into built-in prompts
Legacy Plan/Do files MUST NOT be copied verbatim into built-in agent prompts. During migration Buddy MAY seed local guidance only with lines that differ from the shipped stock legacy templates, once.

#### Scenario: Custom legacy guidance migrated once
- **WHEN** an upgrade finds a legacy Plan or Do file whose content differs from the stock template
- **THEN** Buddy writes only the differing custom lines into the corresponding local guidance files, leaves the legacy file untouched, and keeps built-in prompts clean

#### Scenario: Stock legacy template ignored
- **WHEN** an upgrade finds legacy Plan/Do files that match the shipped stock content
- **THEN** Buddy seeds no guidance file and generates only clean built-in agent prompts

### Requirement: Prompt regeneration failures reported
A failed or unreadable built-in prompt regeneration MUST be reported and MUST NOT silently fall back to legacy Plan/Do prompts.

#### Scenario: Regeneration failure reported
- **WHEN** a built-in prompt cannot be regenerated or read
- **THEN** Buddy reports the failure and does not substitute a legacy Plan/Do prompt for the active request

### Requirement: Existing interfaces unchanged
This change MUST NOT alter config or auth file formats, status `mode` values, the `/plan` and `/do` aliases, agent selection commands, or the Propose/Update-to-Apply handoff and its approval gate.

#### Scenario: Legacy alias still works
- **WHEN** a user issues `/do my-change`
- **THEN** Buddy treats it as an explicit Apply authorization with the existing handoff and approval behavior

#### Scenario: External status unchanged
- **WHEN** a status report is emitted after this change
- **THEN** its external `mode` value remains `plan` or `do` as before
