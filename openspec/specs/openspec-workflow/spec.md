# openspec-workflow Specification

## Purpose

Keep interactive planning and implementation targeted while preserving OpenSpec's authoritative artifacts, project scope, and explicit authorization boundary.

## Requirements

### Requirement: Two explicit REPL modes
Buddy SHALL start in Plan and provide /plan, /do, and /exit commands. Plan MUST stop after presenting planning artifacts; only a subsequent explicit user /do command can start implementation. Mode changes MUST preserve the selected change and reload the selected mode's prompt and model. Switching MUST wait for active jobs to finish or be cancelled.

#### Scenario: Build request in Plan
- **WHEN** a user asks Plan to build a feature
- **THEN** Buddy plans the change, presents artifacts, and waits without automatically entering Do

#### Scenario: Explicit implementation
- **WHEN** the user issues /do with a selected ready change and no running jobs
- **THEN** Buddy switches to Do and applies that change using its configured model

### Requirement: Resolve OpenSpec before writing
Buddy SHALL use the installed OpenSpec CLI directly and honor its resolved root, planning home, action context, selected store, and default schema. Missing roots, unresolved stores, invalid declarations, or missing CLI MUST stop workflow writes with an actionable message. Initialization MUST require explicit user authorization.

#### Scenario: Store-backed project
- **WHEN** OpenSpec resolves the project to a registered store
- **THEN** Buddy uses returned artifact paths and scope constraints rather than assuming repository-local paths, preserving selected store flags on follow-up commands

#### Scenario: No project root
- **WHEN** OpenSpec reports no root
- **THEN** Buddy asks how to proceed without creating an openspec directory as a side effect

### Requirement: Targeted complete proposal
Plan SHALL clarify material ambiguity, inspect relevant project context, and create every artifact transitively required by apply using CLI instructions and dependency order. It MUST respect skipped and conditional artifacts, reread dependencies before drafting, and validate before declaring readiness. Existing change-name conflicts MUST require user selection rather than overwrite.

#### Scenario: Default schema proposal
- **WHEN** Plan proposes a understood feature under spec-driven
- **THEN** it creates proposal, capability delta specs, applicable design, and tasks, reports validation results and paths, and stops

#### Scenario: Customized workflow
- **WHEN** a schema defines different artifacts or skipped specs
- **THEN** Plan follows the returned dependency graph and instructions without forcing default filenames or creating skipped artifacts

### Requirement: Apply tracks verified work
Do SHALL consume fresh status and apply instructions, read returned context files, and stop on blocked states, unclear scope, or implementation blockers. It MUST mark tasks complete only after required behavior and checks succeed, refresh task locations before edits when stale, and verify updated progress. It MUST NOT auto-archive.

#### Scenario: Blocked apply
- **WHEN** apply instructions return blocked with missing artifacts
- **THEN** Do reports the missing requirements and performs no implementation

#### Scenario: Completed task
- **WHEN** Do finishes and verifies a task
- **THEN** it updates that task's current checkbox and refreshes CLI progress before proceeding

### Requirement: Efficient context without losing authority
Buddy SHALL reuse unchanged instructions and guidance within a turn, keep stable request prefixes, and avoid duplicated context blocks. It MUST refresh changed files and CLI state at workflow boundaries, preserve unresolved tasks and relevant error evidence, and stop visibly before exceeding the configured model context limit rather than silently discarding required context.

#### Scenario: Unchanged guidance
- **WHEN** several tool-result follow-ups use unchanged guidance
- **THEN** each request contains one guidance copy with stable prefix content and no duplicate newly appended guidance

#### Scenario: Context limit reached
- **WHEN** the next request would exceed the selected model's configured context limit
- **THEN** Buddy pauses with an actionable context-limit message instead of dropping required instructions or sending an oversized request

### Requirement: Automatic context compaction
Buddy SHALL compact oldest completed history into a handoff summary and continue when a request would exceed the model context limit and `autoCompact` is enabled (default true, per-mode config). Compaction MUST preserve tool-call pairing and unresolved tasks, MUST be announced visibly, and MUST NOT alter the stable prefix.

#### Scenario: Long Do run compacts and continues
- **WHEN** autoCompact is enabled and the next request would exceed the limit
- **THEN** Buddy announces the compaction, replaces compacted history with the handoff summary, and continues the task

#### Scenario: Compaction preserves pairing and pending work
- **WHEN** history contains interleaved assistant text, tool calls, and results plus unresolved tasks
- **THEN** the summary keeps tool exchanges paired and lists every unresolved task with its evidence paths
