# Proposal

## Why

Even with collapsible tool output, a working session still prints streamed model prose ("thinking"), job excerpts, and full metrics, which floods the screen during long agentic runs. Users who only want to follow what the agent did need a strictly smaller, chronological view focused on tool activity and cost.

## What Changes

- Add an opt-in top-level `display.mode` config flag with values `default` and `minimal`; `default` preserves today's screen output and remains the fallback when the flag is absent.
- In `minimal` mode, suppress streamed model prose on screen (hidden "thinking") while keeping the complete assistant text in model history and the turn result.
- In `minimal` mode, print one concise line per tool call with a timestamp and a classification for bash calls: `read` or `edit` (plus `run`/`job`/`status` for other operations), rather than a summarized job block with excerpt and log path.
- In `minimal` mode, print one concise token-usage line per round with a timestamp (provider-reported usage or labeled estimates), replacing the verbose metrics line.
- Keep the normal input prompt, status reporting, error/harness notices, and switch-approval prompt intact; no change to model-visible tools, prompts, or agent authorization boundaries.
- Piped (non-TTY) output stays plain text and follows the same minimal content rules when enabled.

## Capabilities

### New Capabilities
- `minimal-display`: Configurable minimal screen mode that hides model thinking and shows timestamped tool-call and token-usage lines.

### Modified Capabilities
<!-- No existing main spec changes behavior: the repl-display spec lives only as an in-flight change delta, and agent-status-reporting is untouched. -->

## Impact

- `src/config.ts`: add `display` config type, default, and validation for `display.mode`.
- `src/display.ts`: minimal formatters for tool-call and token lines with timestamps and bash read/edit classification.
- `src/repl.ts`: gate streamed text, job blocks, and metrics output behind display mode while preserving history and turn results.
- `README.md`: document the new config flag and minimal output behavior.
- Tests: config validation, minimal formatting, and end-to-end screen output in minimal mode.
