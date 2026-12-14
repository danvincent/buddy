# Spec Delta

## MODIFIED Requirements

### Requirement: Private local configuration and prompts
Buddy SHALL keep config, credentials, system-plan.md, and system-do.md under ~/.buddy/. Config MUST select a provider and model for each mode. Initialization MUST preserve existing files; invalid config or unreadable prompts MUST fail visibly before inference. Secrets MUST NOT appear in model context, normal diagnostics, or authentication logs. Job output that contains a known secret value MUST be redacted before it enters model history.

#### Scenario: First start and subsequent start
- **WHEN** Buddy initializes its home directory and later starts again
- **THEN** it creates missing defaults with private permissions and preserves user-edited config and prompts

#### Scenario: Different mode models
- **WHEN** Plan and Do have different configured provider/model pairs
- **THEN** each mode uses its own pair and corresponding system prompt

#### Scenario: Invalid config
- **WHEN** a required model selection is missing or config is malformed
- **THEN** Buddy names the configuration error before making an inference request

#### Scenario: Job output contains a secret
- **WHEN** a shell job prints a value matching a known credential
- **THEN** the model-visible observation carries the redacted form, and the full value stays only in the private log

## ADDED Requirements

### Requirement: Interrupted key entry leaves a usable terminal
Buddy SHALL restore the terminal when masked key entry is interrupted.

#### Scenario: User aborts key entry
- **WHEN** the user presses Ctrl-C during masked API-key entry
- **THEN** raw mode is restored before Buddy exits or returns to the prompt
