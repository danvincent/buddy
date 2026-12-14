## 1. Configuration

- [x] 1.1 Add `PromptConfig { style: "plain" | "minimal" | "powerline" | "nerd" }` and optional `prompt?: PromptConfig` to `BuddyConfig` in `src/config.ts`; default to plain when absent, leave `DEFAULT_CONFIG` plain-compatible, and validate strictly (string from the four values, visible error naming `plain|minimal|powerline|nerd`).
- [x] 1.2 Add tests in `tests/config.test.ts` covering absent `prompt`, each valid style, invalid string, and non-string values; verify a config without `prompt` still loads and fails before inference on invalid values.

## 2. Prompt renderer

- [x] 2.1 Create `src/prompt.ts` exporting `renderPrompt(input)` with inputs style, mode, selected change, cwd, home, job count, status state, and color/tty flag; `plain` or `!color` returns exactly `buddy(<mode>)> `.
- [x] 2.2 Implement styled single-line blocks in fixed order (mode, change when set, cwd, jobs when > 0) with distinct ANSI colors and reset after every color, ending in `❯ ` for `minimal`, `powerline`, and `nerd`.
- [x] 2.3 Implement deterministic bounded content: `~` home abbreviation, cwd capped at 40 chars preserving the final component, change names capped at 24 chars with ellipsis, and block content derived only from safe metadata (no prompt/model/job text or secrets).
- [x] 2.4 Isolate Nerd Font codepoints in one `GLYPHS` map used only by `nerd`, with a `glyphs: boolean` flag so the same labels render without private-use-area characters; keep `minimal` and `powerline` glyph-free apart from the `❯ ` separator.
- [x] 2.5 Add `tests/prompt.test.ts` covering default/plain bytes, each style on TTY and non-TTY, block order/content, ANSI colors with resets, glyph isolation, long cwd/change truncation, and secret-free output.

## 3. Status read access

- [x] 3.1 Add a read-only snapshot accessor to `StatusReporter` in `src/status.ts` exposing the latest state already tracked internally; verify no new emissions, OSC writes, or status-file writes occur and the snapshot reflects reported transitions.

## 4. REPL wiring

- [x] 4.1 In `src/main.ts`, add one prompt helper that calls `renderPrompt` with `repl.mode`, `repl.selectedChange`, cwd/home, `repl.jobs.livePids().length`, the status snapshot state, style from config, and `supportsColor()`; use it for the initial prompt and replace the three hardcoded `buddy(<mode>)> ` strings.
- [x] 4.2 Refresh the prompt after every command and turn, including mode/change switches and login handling, while keeping prompt bytes out of `repl.onOutput` and model history; verify with `tests/main.test.ts` that a `/plan`/`/do` switch updates the styled prompt and that piped runs stay byte-identical to plain output.

## 5. Documentation and validation

- [x] 5.1 Document `prompt.style` values, the plain default, Nerd Font setup (Cascadia Code Nerd Font), `nerd` glyph behavior and fallback, and non-TTY behavior in the README config/prompt sections.
- [x] 5.2 Run the full Bun test suite and typecheck; verify plain-mode output bytes are unchanged from before this change and deliver a compact validation summary.
