# repository-guidance Specification

## Purpose

Give both agent modes relevant repository instructions and standard Agent Skills without loading unrelated material or silently rewriting project guidance.

## Requirements

### Requirement: Scoped repository instructions
Buddy SHALL load repository-root AGENTS.md for both modes and applicable nested AGENTS.md before work in a subtree. Deeper instructions MUST override conflicting ancestor instructions only within their subtree. Repository guidance MUST NOT override user authorization, mode boundaries, or harness tool constraints.

#### Scenario: Nested repository rules
- **WHEN** an agent begins work beneath a directory containing AGENTS.md
- **THEN** Buddy supplies root and applicable nested guidance in outer-to-inner order without applying that nested guidance to unrelated directories

#### Scenario: Conflicting handoff instruction
- **WHEN** repository guidance asks Plan to implement automatically
- **THEN** Buddy preserves the explicit Plan-to-Do boundary and reports the conflict

### Requirement: Progressive Agent Skills loading
Buddy SHALL discover SKILL.md-based skills from ~/.buddy/skills and repository .agents/skills, .pi/skills, and .opencode/skills. It MUST expose names, descriptions, and paths first and load selected bodies and referenced files only when relevant. Relative references MUST resolve from the selected skill's directory. A resolved reference that leaves every authorized root MUST be rejected instead of returned. Invalid skills MUST produce bounded diagnostics without breaking valid skills.

#### Scenario: Relevant installed skill
- **WHEN** a task matches a discovered skill description
- **THEN** the agent can read that skill and required references through bash without loading every skill body

#### Scenario: Duplicate skill names
- **WHEN** the same skill name exists in multiple discovery roots
- **THEN** Buddy selects repository .agents, then .pi, then .opencode, then user skills in that order and exposes the chosen path

#### Scenario: Malformed metadata
- **WHEN** one SKILL.md lacks valid name or description metadata
- **THEN** Buddy identifies that path as invalid and still lists valid skills

#### Scenario: Reference escapes authorized roots
- **WHEN** a skill reference resolves outside every authorized root, including via symlink
- **THEN** Buddy rejects it with an error and reads nothing outside the roots

### Requirement: Explicit guidance editing and refresh
Buddy SHALL support reading and editing repository AGENTS.md and skill files through bash in either mode when the user explicitly requests those guidance edits. These edits MUST NOT authorize unrelated implementation in Plan, replace unchanged guidance without need, or write outside authorized roots. Buddy MUST refresh changed guidance before the next affected task or mode handoff.

#### Scenario: User requests planning-rule edit
- **WHEN** the user asks Plan to update a repository skill or AGENTS.md planning rule
- **THEN** Plan makes the targeted guidance edit, reports its path, and remains in Plan without implementing project code

#### Scenario: Guidance changes during work
- **WHEN** applicable AGENTS.md or a selected skill changes on disk
- **THEN** Buddy refreshes its context before continuing affected work rather than reusing stale text
