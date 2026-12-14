# Design

## Context

See `proposal.md` for motivation. Today `renderPrompt` (`src/prompt.ts`) builds styled prompts from a fixed set of blocks (agent label, selected change, cwd, job count) supplied through `RenderPromptInput`, and `promptFromRepl` (`src/main.ts`) is the sole caller that assembles that input from safe REPL/status metadata. The active model config is resolved by `agentConfig(config, agent)` / `agentMode(agent)` in `src/config.ts`, the same helper the inference path in `repl.ts` uses. The `prompt-style` spec pins plain and non-TTY output to byte-identical legacy bytes and requires dynamic content to be bounded and secret-free.

## Goals / Non-Goals

**Goals:**
- Surface the active agent's resolved provider and model as one additional styled block (`<provider>:<model>`).
- Reuse existing config resolution so the displayed pair cannot drift from inference.
- Preserve all existing plain/non-TTY byte contracts and secret/bounding guarantees.

**Non-Goals:**
- No new config keys or user-facing switches for the model block.
- No changes to inference, providers, or the system/agent prompts.
- No change to status reporting (OSC/`status.json`) or model history; the prompt stays local UI.
- No altering the block behavior or ordering of existing blocks beyond inserting the new block.

## Decisions

1. **Add a `model` field to `RenderPromptInput`, rendered as a new block between `change` and `cwd`.** Rationale: provider/model is stable session context like the change label, not volatile like job count. The existing `block()` helper already handles color+icon+reset, so the new block reuses it with a new distinct color. Alternative: append after job count — rejected because job count is volatile and the fixed order is documented/spec'd; inserting before cwd keeps stable context grouped. The spec enumerates the new order (mode, change, provider/model, cwd, jobs).

2. **Resolve the pair at the composition boundary in `main.ts` via `agentConfig(config, repl.agent)`.** Rationale: `promptFromRepl` already holds the config-derived values and is the single source of prompt bytes; passing the resolved `{provider, model}` into `renderPrompt` keeps the renderer a pure function and avoids importing config into the prompt module. Alternative: read config inside `renderPrompt` — rejected because it would couple the renderer to config and duplicate resolution logic, risking drift from inference.

3. **Format as `<provider>:<model>` and bound/sanitize via the same `redactSecrets` + truncation used for change names.** Rationale: reuses the established secret-scrubbing and bounded-content path; provider and model are known short enums/ids, so a single shared truncation cap on the composed string is sufficient. Only rendered in styled TTY branches; plain and `color:false` early-return paths are untouched.

4. **Do not add a Nerd Font glyph for the model block unless a glyph already exists for a suitable icon.** Rationale: glyph isolation is already centralized in `GLYPHS`; reusing an existing glyph or emitting none keeps nerd/minimal/powerline consistent and avoids requiring new font codepoints. The spec only mandates a distinct color, not a glyph.

## Risks / Trade-offs

- [Model string drift if config changes mid-session] → Re-resolve from the same `agentConfig` helper on every prompt render (prompts are recomputed each turn), so the display always reflects current config and agent.
- [Long or secret-bearing model value could leak] → Route the composed string through `redactSecrets` and a truncation cap before rendering; covered by tests and spec.
- [Existing block-order/byte tests may break] → Keep insertion strictly inside the styled branch; plain and non-TTY early returns unchanged; update order assertions to include the new block only where a model is supplied.
- [Tests that construct `RenderPromptInput` without a model] → Treat `model` as optional; omit the block when absent so existing unit tests remain valid and backward compatible.

## Migration Plan

Add the optional field and block in `prompt.ts`, pass the resolved pair from `main.ts`, update tests and README. No data migration; config shape is unchanged. Rollback is a revert of the four touched files.

## Open Questions

None.
