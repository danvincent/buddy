# Proposal

## Why

The styled REPL prompt shows the active agent, change, directory, and job count, but not which model is actually answering. Plan and Do (and per-agent overrides) can use different provider/model pairs, so a user toggling agents or editing config has no at-a-glance confirmation of the active model. Surfacing provider and model in the prompt makes the current inference target visible without opening config or the debug log.

## What Changes

- Add a model context block to styled (`minimal`, `powerline`, `nerd`) prompts showing the active agent's configured provider and model, e.g. `copilot:gpt-4.1`.
- Derive the block from the same resolved configuration the inference path uses, so it reflects per-agent overrides and plan/do mappings.
- Place the block in the existing fixed block order with its own ANSI color and reset, and keep it on one line ending in `❯ `.
- Keep `plain` style and all non-TTY output byte-identical to `buddy(<mode>)> ` — no model text, ANSI, or glyphs.
- Bound and sanitize the provider/model text like other dynamic content so no secrets or unbounded strings can reach the prompt.
- Update README prompt-style documentation to describe the new block.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `prompt-style`: add a requirement for a provider/model block in styled TTY prompts, derived from resolved agent config, with plain/non-TTY output unchanged.

## Impact

- `src/prompt.ts` — extend `RenderPromptInput` and `renderPrompt` with a model block/color/glyph.
- `src/main.ts` — pass the resolved provider/model for the active agent into `promptFromRepl`.
- `src/config.ts` — reuse `agentConfig`/`agentMode` resolution (no new config surface).
- `tests/prompt.test.ts` — cover the block's presence, ordering, sanitization, and absence in plain/non-TTY renders.
- `README.md` — document the model block under "Prompt style (`prompt.style`)".
