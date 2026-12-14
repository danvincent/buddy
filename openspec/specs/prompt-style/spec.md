# prompt-style Specification

## Purpose

Define a configurable interactive REPL prompt so users can choose a plain or styled prompt with optional Nerd-Font glyphs and Oh My Posh-inspired context blocks, while keeping plain and non-TTY output byte-identical and free of secrets.

## Requirements

### Requirement: Prompt style configuration
The system SHALL accept an optional top-level `prompt` object in `~/.buddy/config.json` with a `style` string field whose accepted values are `plain`, `minimal`, `powerline`, and `nerd`. Omitting `prompt` or `style` SHALL select `plain` without requiring users to edit existing configs. Non-string or unrecognized values SHALL be rejected before inference with a visible configuration error naming the valid styles.

#### Scenario: Default keeps the current prompt
- **GIVEN** a config with no `prompt` field
- **WHEN** the REPL starts
- **THEN** the displayed prompt is exactly `buddy(<mode>)> ` for both plan and do modes, with Nerd Font glyphs disabled

#### Scenario: Invalid style is rejected
- **GIVEN** a config containing `"prompt": { "style": "emoji" }` or `"prompt": { "style": 7 }`
- **WHEN** the config is loaded
- **THEN** startup fails with a visible error listing `plain|minimal|powerline|nerd` and no inference request is made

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

### Requirement: Glyph font support
The `nerd` style SHALL use Nerd Font private-use-area codepoints for the mode, change, directory, and job blocks, plus the `❯ ` separator. All other styles SHALL use only the `❯ ` separator and ordinary Unicode/ASCII characters. Glyph choice SHALL be isolated in one module so a fallback path can omit glyphs without changing the prompt's semantic content.

#### Scenario: Nerd style uses private-use glyphs
- **GIVEN** TTY stdout and style `nerd`
- **WHEN** the prompt is rendered
- **THEN** the mode, change, directory and job blocks use Nerd Font private-use-area codepoints, while all other styles emit only ordinary characters plus the `❯ ` separator


### Requirement: Graceful font fallback
The system SHALL NOT download fonts, modify the terminal, or require font installation to start; when a Nerd Font is unavailable the user SHALL be able to select another style via config.

#### Scenario: Nerd style glyphs are isolated
- **GIVEN** style `nerd` and TTY stdout
- **WHEN** the prompt is rendered
- **THEN** the output contains Nerd Font codepoints for individual blocks and the `❯ ` separator, and a renderer configured with glyphs disabled emits the same labels without those codepoints

#### Scenario: No font dependency
- **GIVEN** a terminal with no Nerd Font installed
- **WHEN** the REPL starts with style `minimal` or `plain`
- **THEN** startup succeeds and the prompt contains no private-use-area codepoints

### Requirement: Bounded dynamic content
Paths and change names rendered in the prompt SHALL be shortened deterministically to a documented maximum length before display. Long paths SHALL be abbreviated using `~` for the home directory and/or a leading ellipsis, preserving the final path components. Change names longer than the maximum SHALL be truncated with an ellipsis. The renderer SHALL NOT depend on prompt text, model output, or job output for block content.

#### Scenario: Long cwd is abbreviated
- **GIVEN** a cwd deeper than 40 characters under the user's home directory
- **WHEN** a styled prompt is rendered
- **THEN** the rendered cwd is at most 40 characters, starts with `~` when under home, and retains the final path component

#### Scenario: Long change name is truncated
- **GIVEN** a selected change name of 80 characters
- **WHEN** a styled prompt is rendered
- **THEN** the change block is truncated with an ellipsis to a documented maximum length and the full name remains available via status reporting

### Requirement: Documentation
The README SHALL document the `prompt.style` values, the `plain` default, the requirement to install a Nerd Font for `nerd` style, the non-TTY behavior, and the exact glyph fallback behavior. Tests SHALL cover default config, invalid values, each style on a TTY and non-TTY, block rendering, colors and resets, cwd/change truncation, and secret-free prompt output.

#### Scenario: Documented config example
- **GIVEN** a user reading the config section of README
- **WHEN** they look for prompt customization
- **THEN** they find a `prompt.style` example, the four valid values, and a note that `nerd` requires a Nerd Font such as Cascadia Code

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
