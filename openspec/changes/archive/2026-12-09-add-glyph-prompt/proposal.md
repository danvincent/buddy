## Why

Buddy's interactive REPL currently draws a plain `buddy(plan)> ` readline prompt and emits origin colors through `src/display.ts`. Users who run Nerd Font / programming-ligature fonts such as Cascadia Code, Cascadia Mono, JetBrains Mono, or Fira Code get no benefit from those glyphs, and the prompt does not surface the rich, at-a-glance context (mode, selected change, provider/model, session state, git location, active jobs) that Oh My Posh-style prompts provide. Because the same stream feeds piped output, logs, and status reporting, any richer prompt must remain safe for non-TTY consumers and must not leak secrets into model context or status records.

## What Changes

- Add an optional `prompt` section to `~/.buddy/config.json` (default preserves today's plain prompt) that selects a prompt style and which context segments are shown. Styles: `plain` (current behavior) and `glyph` (Nerd-Font-aware, Oh My Posh-inspired segments with programmable separators).
- Render prompt segments for: current mode (`plan`/`do`), selected change, provider/model, working directory (home abbreviated), git branch/dirty marker when inside a repo, active job count, and selected status state; segment visibility configurable.
- Use Nerd-Font code points for icons behind a config flag (`glyphs: true`) with an ASCII fallback for fonts/systems without glyph support; emit ANSI colors only for TTY/color-enabled sessions, matching current display rules.
- Refresh the prompt on every state transition that changes context (mode/change switches, job start/finish, status changes), while avoiding any model-visible prompt text: the prompt is a local UI concern and never enters request history.
- Document font setup (Cascadia Code/Nerd Font variants), config schema, examples, and TTY/piped-output behavior in README.

## Capabilities

### New Capabilities
- `glyph-prompt`: Configurable, Oh My Posh-style REPL prompt with optional Nerd-Font glyphs, themed segments, ASCII fallback, and non-TTY-safe output.

### Modified Capabilities
- `buddy-repl`: Interactive prompt rendering moves from a static readline string into a prompt renderer driven by REPL state; plain style preserves existing bytes.
- `agent-status-reporting`: Status state becomes a read-only input to the prompt renderer; no new status emissions or status file fields are introduced.

## Impact

- `src/main.ts` (readline prompt string creation and refresh), `src/config.ts` (prompt config type/default/validation), `src/repl.ts` or a new `src/prompt.ts` renderer, `src/display.ts` (reuse color gating).
- Tests in `tests/config.test.ts`, `tests/display.test.ts` / new `tests/prompt.test.ts`, `tests/main.test.ts` for TTY vs piped output and glyph-vs-ASCII bytes.
- README config and prompt sections; no changes to provider protocols, job semantics, guidance/skill discovery, model prompts, or status-file format.
