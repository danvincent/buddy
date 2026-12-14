# Spec Delta

## MODIFIED Requirements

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
