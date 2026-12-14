# Spec Delta

## Purpose

Defines the styled REPL prompt's identity label so it names the active OPSX agent, aligning the on-screen prompt with the four-agent workflow while keeping plain and piped output stable.

## ADDED Requirements

### Requirement: Styled prompt label names the active agent

When a non-plain style is selected and stdout is a TTY, the prompt's mode/label block SHALL display the active agent as one of `EXPLORE`, `PROPOSE`, `UPDATE`, or `APPLY`. The label SHALL be derived from the selected agent identity and MUST NOT fall back to a legacy `PLAN` or `DO` compatibility label. Selecting or switching agents SHALL update the label to match the active agent on the next rendered prompt.

#### Scenario: Default agent label
- **GIVEN** TTY stdout, a styled prompt, and no agent selected beyond the startup default
- **WHEN** the prompt is rendered
- **THEN** the label block reads `PROPOSE` and contains neither `PLAN` nor `DO`

#### Scenario: Label follows an agent switch
- **GIVEN** TTY stdout and a styled prompt
- **WHEN** the user selects `/explore`, `/update`, or `/apply`
- **THEN** the rendered label reads `EXPLORE`, `UPDATE`, or `APPLY` respectively and shows no legacy mode label

#### Scenario: No mode-label fallback
- **GIVEN** a styled prompt render with an agent identity available
- **WHEN** the renderer derives the label
- **THEN** it uses the agent identity and never substitutes a compatibility `PLAN`/`DO` string

### Requirement: Plain and non-TTY prompts remain byte-identical

The `plain` style and all non-TTY renders SHALL remain byte-identical to `buddy(<mode>)> `, using the external `plan`/`do` compatibility mode. Agent labeling SHALL apply only to styled TTY output and MUST NOT alter plain or piped bytes.

#### Scenario: Plain prompt unchanged
- **GIVEN** any selected agent and style `plain`
- **WHEN** the prompt is rendered on a TTY
- **THEN** the output is exactly `buddy(plan)> ` or `buddy(do)> ` for the compatibility mode with no agent label

#### Scenario: Piped prompt unchanged
- **GIVEN** stdout is not a TTY and any configured style
- **WHEN** the prompt is rendered
- **THEN** the output is exactly `buddy(<mode>)> ` with no ANSI escapes, agent label, or glyphs
