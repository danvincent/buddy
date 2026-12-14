## Context

`src/main.ts` owns the readline interface and currently hardcodes `buddy(plan)> ` / `buddy(${repl.mode})> ` in three places. `src/display.ts` has the existing color gate (`paint`, `supportsColor`) and origin colors. `src/status.ts` already tracks lifecycle state, but its reporter is a write-only sink; the prompt needs read-only access to the latest state. `src/config.ts` defines `BuddyConfig`, validation, and defaults; unknown fields are currently tolerated only inside known objects, so a new `prompt` object needs explicit validation.

Buddy serves three consumers on one stdout: interactive TTY, piped output (tests and users), and terminal observers via OSC/status file. Any prompt enhancement must be TTY-only and byte-identical to today when piped. Prompt text must never enter request history (it is local UI), and dynamic values must be bounded and secret-free.

## Goals

- Provide Oh My Posh-inspired, single-line prompt blocks (mode, change, cwd, jobs) with distinct ANSI colors and a `❯ ` separator.
- Offer four styles: `plain` (current bytes), `minimal`, `powerline`, `nerd` (Nerd Font glyphs), with an isolated glyph map so fallback styles omit private-use-area codepoints.
- Keep prompt rendering stateless and synchronous: derived from small inputs (mode, change, cwd, job count, status state, style/TTY flags).
- Preserve piped output, status file format, provider protocols, and model prompts unchanged.

## Non-Goals

- No font download/installation, terminal configuration, or runtime font detection.
- No right prompt, multiline prompt, git network calls, or command timing blocks.
- No changes to status emissions, status file fields, or model-visible prefixes.
- No readline editing behavior changes beyond swapping the prompt string.

## Approach

1. **Config** (`src/config.ts`): add `PromptConfig { style: "plain" | "minimal" | "powerline" | "nerd" }` and optional `prompt` on `BuddyConfig`. Default `{}` => `plain`. Validate style strictly (string, one of four), error naming valid values. Extend `DEFAULT_CONFIG` and README config schema.

2. **Renderer** (new `src/prompt.ts`): export `renderPrompt(input)` returning a string. Inputs: style, mode, selected change, cwd, home, job count, status state, and a `tty`/`color` boolean. Rules:
   - `plain` or `!color` => exactly `buddy(${mode})> `.
   - Styled: fixed block order mode, change (only when set), cwd, jobs (only when > 0), each colored with reset after; end with `❯ `.
   - `minimal`/`powerline`: no PUA glyphs; differ in block labels/separator treatment while sharing the segment builder.
   - `nerd`: prepend PUA codepoints from a single `GLYPHS` map; renderer receives a `glyphs: boolean` flag so the same labels render without glyphs in fallback/tests.
   - Cwd: replace home prefix with `~`, then if > 40 chars keep `~` plus last components with leading `…`; change names > 24 chars truncated with `…`. All content from safe metadata only.

3. **Status read access** (`src/status.ts`): add `StatusReporter.current(): { state: AgentState; ... }` (or `snapshot()`) exposing the latest record already stored internally; no new emissions or file writes.

4. **Wiring** (`src/main.ts`): build one `renderPrompt` helper that reads `repl.mode`, `repl.selectedChange`, `repl.jobs.livePids().length`, `reporter.snapshot().state`, cwd/home, and `supportsColor()`. Use it for initial `rl.setPrompt` and after every command/turn; replace the three duplicate strings. No prompt bytes go through `repl.onOutput` or model history.

5. **Tests**: `tests/config.test.ts` for defaults/validation; `tests/prompt.test.ts` for styles, TTY vs non-TTY bytes, colors/resets, glyph isolation, truncation; `tests/main.test.ts` for prompt refresh after mode switch. Keep `tests/display.test.ts` unchanged except if color helper reuse is extracted.

6. **Docs**: README config example with `prompt.style`, four values, Nerd Font note (Cascadia Code Nerd Font), non-TTY behavior, and fallback guidance.

## Risks / Trade-offs

- readline redraws the prompt string on `rl.prompt()`; no cursor movement is used, so plain scrollback remains intact.
- Job count is sampled when the prompt is (re)set; terminal notifications from async jobs may arrive between samples. This is acceptable: the status OSC channel remains authoritative for live state.
- Nerd Font PUA codepoints display as tofu without a font; documented and avoidable via `minimal`/`powerline`.
- Truncation constants are arbitrary but documented and test-covered.

## Migration Plan

Adding `prompt` is backward compatible: absent field => plain style with current bytes. Existing configs and prompts need no edits. No archive of prior changes required for this change.

## Open Questions

- Whether `powerline` should use actual powerline separator glyphs (would add PUA dependency) or remain glyph-free: current design keeps it glyph-free; only `nerd` uses PUA.
