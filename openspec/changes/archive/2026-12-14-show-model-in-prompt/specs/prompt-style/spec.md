# Spec Delta

## MODIFIED Requirements

### Requirement: Oh My Posh-inspired prompt blocks
When a non-plain style is selected and stdout is a TTY, the system SHALL render a single-line prompt from fixed, ordered blocks: mode, selected change, active provider and model, working directory, and active job count. Each block SHALL use distinct ANSI colors, and every emitted color SHALL be followed by a reset sequence. The prompt SHALL end with a `❯ ` (U+276F) separator for styled modes followed by a single space. Plain style and non-TTY output SHALL remain byte-identical to the existing `buddy(<mode>)> ` prompt.

#### Scenario: Minimal prompt blocks
- **GIVEN** TTY stdout, style `minimal`, plan mode with no selected change, cwd `~/src/buddy`, zero active jobs
- **WHEN** the prompt is rendered
- **THEN** output contains a colored `PLAN` label, the active provider/model (e.g. `copilot:gpt-4.1`), a shortened cwd `~/src/buddy`, a `❯ ` separator, and no glyph codepoints outside the separator

#### Scenario: Powerline prompt blocks
- **GIVEN** TTY stdout, style `powerline`, do mode with selected change `add-glyph-prompt`, cwd `/home/daniel/source/buddy`, two active jobs
- **WHEN** the prompt is rendered
- **THEN** output is one line containing `DO`, the change name, the active provider/model, a shortened cwd, a job count of `2`, and a `❯ ` separator with ANSI color and reset sequences between blocks

#### Scenario: Piped output is unchanged
- **GIVEN** stdout is not a TTY and any configured style
- **WHEN** the prompt is rendered
- **THEN** the emitted prompt is `buddy(<mode>)> ` with no ANSI escapes and no Unicode glyphs

## ADDED Requirements

### Requirement: Styled prompt shows the active provider and model
When a non-plain style is selected and stdout is a TTY, the prompt's provider/model block SHALL show the provider and model resolved for the active agent (including per-agent overrides and plan/do mappings) in the form `<provider>:<model>`. The value SHALL be bounded and sanitized like other dynamic prompt content so unbounded or secret-bearing text cannot reach the prompt. Plain style and non-TTY output SHALL NOT contain provider/model text.

#### Scenario: Active pair is shown
- **GIVEN** TTY stdout, a styled prompt, and the active agent resolving to provider `copilot` and model `gpt-4.1`
- **WHEN** the prompt is rendered
- **THEN** a block containing `copilot:gpt-4.1` appears in the prompt

#### Scenario: Pair follows agent switches and overrides
- **GIVEN** a per-agent model override for a different agent than the current one
- **WHEN** the user switches to that agent and the prompt is rendered
- **THEN** the block shows that agent's resolved provider and model instead of the previous pair

#### Scenario: Pair is bounded and secret-free
- **GIVEN** a configured model string containing a known secret value or exceeding the dynamic-content bound
- **WHEN** the styled prompt is rendered
- **THEN** no secret value appears and the rendered block is bounded in length

#### Scenario: Plain and piped output unchanged
- **GIVEN** style `plain` on a TTY, or any style with stdout not a TTY
- **WHEN** the prompt is rendered
- **THEN** the output is exactly `buddy(<mode>)> ` with no provider/model text, ANSI escapes, or glyphs
