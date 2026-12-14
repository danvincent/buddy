# Tasks

## 1. Renderer support for the model block

- [x] 1.1 Add an optional `model?: { provider: string; model: string }` field to `RenderPromptInput` in `src/prompt.ts` and a distinct color plus optional Nerd glyph entry for the model block; verify the type compiles with `bun run build` (or `tsc --noEmit`).
- [x] 1.2 In `renderPrompt`, when the styled branch has a `model`, sanitize `<provider>:<model>` via `redactSecrets` and bound it to the documented dynamic-content cap, then insert a colored block between `change` and `cwd`; verify a unit test asserts the block's presence, color/reset, and placement for style `minimal`.
- [x] 1.3 Keep the `plain` and `color:false` early-return paths untouched so no model text appears; verify existing byte-identity tests still pass (`bun test tests/prompt.test.ts`).

## 2. Resolve and pass the active pair

- [x] 2.1 In `src/main.ts`, resolve the active agent's config with `agentConfig(config, repl.agent)` and pass `{ provider, model }` into `promptFromRepl`'s `renderPrompt` call; verify the rendered prompt on a TTY shows the configured pair (e.g. `copilot:gpt-4.1`) and follows an agent switch to an override.

## 3. Tests and documentation

- [x] 3.1 Extend `tests/prompt.test.ts` with cases for: active pair shown, block order including model, plain/non-TTY unchanged with model present, and secret/bound sanitization of an oversized or secret-bearing model string; verify `bun test` passes.
- [x] 3.2 Document the provider/model block under "Prompt style (`prompt.style`)" in `README.md` (order, format, styled-only, bounded/sanitized); verify the README example matches rendered behavior.
