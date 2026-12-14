# Design

## Context

See `proposal.md` for motivation. Today `src/repl.ts` calls `onOutput` at ~10 sites with mixed leading/trailing newlines; `src/main.ts` adds `\r\n\r\n` after each turn; `src/display.ts` owns color (`paint`), the job block, metrics, and minimal tool/token lines; `src/prompt.ts` owns the styled prompt. There is no runtime TUI dependency — the `add-buddy-repl` design chose zero-dependency ANSI rendering to keep startup fast and piped output identical, and that constraint still stands. Job full bodies live in private logs and model history; full assistant text lives in history and the turn result.

## Goals / Non-Goals

**Goals:**
- One screen-output choke point that guarantees a single blank-line separator between emitted blocks, in both display modes.
- Assistant text rendered last and visually dominant; support output rendered compactly and dimly.
- Deterministic, bounded, inert markdown formatting of assistant text on TTY, with piped output unchanged.
- Job output on screen reduced to a compact roll-up without losing log/history/turn-result access.

**Non-Goals:**
- No alternate screen, cursor movement, line rewriting, scroll region, or input ownership changes (readline stays in `main.ts`).
- No new runtime dependency; no full-screen TUI framework (reaffirming `add-buddy-repl` design §8).
- No config schema change, no prompt-byte change, and no change to status reporting, tools, agent prompts, or authorization.
- No full markdown implementation (tables, links, images, HTML, math), no streaming re-render of partial blocks, and no change to `minimal` mode's hidden-prose rule.

## Decisions

### 1. Block emitter in `src/display.ts`, all screen writes routed through it

Add a small `ScreenWriter` (or equivalent function) that accepts a block of text plus an origin, trims only separator whitespace from the block's edges, and emits `block + "\n"` with a single preceding blank line when a prior block exists. `src/repl.ts` sends every on-screen emission (prose, job roll-up, tool/token lines, metrics, notices, switch prompt) through it; `src/main.ts` uses the same helper before the next prompt instead of `\r\n\r\n`. Internal newlines in an assistant answer (including its own blank lines) are preserved; only the seam between blocks is normalized.

**Alternatives:** (a) Scatter `\n\n` edits across ~10 `onOutput` calls — rejected: regressions in separators are easy and the invariant is unverifiable. (b) Adopt a TUI library for layout — rejected: the project deliberately avoided full-screen frameworks for startup latency and piped parity; a dependency would widen scope and risk. (c) Buffer/flush whole turns — rejected: would break live streaming and the existing async-job cadence.

### 2. Assistant-first ordering and prominence

`src/repl.ts` keeps prose streaming through the model-colored path but ensures the final rendered answer appears as one contiguous block before job/tool support blocks; the existing `paint(..., "model", color)` remains the dominant style. Support lines use the existing `"command"` gray. Job blocks, metrics, tool lines and notices are never suppressed — only restyled/reordered — so `minimal` mode keeps its timestamped lines and critical notices.

**Alternatives:** (a) Hide support output entirely — rejected: specs require it remain visible and it carries log paths. (b) Add new colors/backgrounds — rejected: the three-origin color scheme is a documented contract.

### 3. Rolled-up job block

Replace the visible excerpt in `formatJobBlock` with a one-line roll-up carrying state, line/byte counts, log path, and `bash read <pid>` hint. The `JobView` data and the `[jobs]` history string built in `nextJobObservation` stay unchanged, so model context, turn result, and logs keep full output. Terminal states and exit codes remain in the roll-up. During an aborted turn, the catch-path job output also goes through the block emitter.

**Alternatives:** (a) Keep a shorter excerpt — rejected: user asked for logs rolled up and less visible. (b) Remove job text from history — rejected: would change model-visible behavior and break existing tests.

### 4. Markdown renderer in `src/display.ts`, inert and bounded

Add a small pure function `renderMarkdown(text, color)` that handles only: ATX-style headings, `**bold**`, `*italic*`, `` `inline code` ``, fenced code blocks, and bullet/numbered list markers. It maps constructs to the existing ANSI colors (model/light blue and command gray) plus intensity, emits resets after each span, and passes through all other characters unchanged. It escapes/strips any ESC or ANSI sequences from model text before styling, never interprets content as commands, applies a fixed input/output cap, and returns raw `text` untouched when `color` is false. Unit tests cover each construct plus hostile payloads.

**Alternatives:** (a) `marked`/`markdown-it` dependency — rejected: output is HTML, not ANSI, and adds a runtime dep contrary to the lightweight constraint. (b) Emit no formatting and just reword prompts — rejected: does not meet the user request. (c) Interpret ANSI from the model for styling — rejected: security and privacy hazard.

### 5. Information contracts and test strategy

`formatToolLine`, `formatTokenLine`, `classifyBash`, `renderPrompt`, status records, config validation, and `minimal` prose suppression are untouched. Tests assert: exact block spacing in default and minimal turns, assistant prominence codes, roll-up has no body lines but keeps log path/hint, markdown construct styling and inert-ESC handling, and byte-identical piped output (same text and separators, zero ANSI). Existing tests that assert old job-excerpt or `\r\n\r\n` behavior are updated deliberately, not silently loosened.

## Risks / Trade-offs

- [Block spacing changes many exact-output tests] → Update fixture assertions in `tests/display.test.ts`, `tests/main.test.ts`, and `tests/opsx-agents.test.ts` to assert the new separator invariant, not weaker content checks.
- [Rolling up job output could hide useful diagnostics on screen] → Keep log path, counts, terminal state and `bash read` hint in the roll-up; full body stays in logs/history.
- [Markdown renderer might mis-style code or links] → Limit to six constructs, pass unknown syntax through verbatim, and fuzz with ESC/ANSI payloads in tests.
- [Piped parity regression] → All styling gated by the existing `color` flag; tests capture non-TTY turns byte-for-byte.
- [Streamed chunks arriving mid-block could add stray separators] → Emitter tracks block boundaries explicitly; only the first chunk of a block contributes a separator.

## Migration Plan

No persisted user data changes. Update `src/display.ts`, `src/repl.ts`, `src/main.ts`, the affected tests, and the README display sections in one change; run `bun test` and `bun run typecheck`. Rollback is a code revert: no config migration and no log/status format change.

## Open Questions

None that would change the specs, approach, or task breakdown.
