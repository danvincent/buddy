# Tasks

## 1. Block emitter and spacing invariant

- [x] 1.1 Add a screen-output block emitter to `src/display.ts` that trims only seam whitespace and contributes exactly one blank line between consecutive blocks, preserving internal newlines (including an answer's own blank lines); verify with unit tests in `tests/display.test.ts` that two emitted blocks yield a single `\n\n` seam and no run of 2+ blank lines is added.
- [x] 1.2 Route all `onOutput` screen emissions in `src/repl.ts` (streamed prose, job observation, tool lines, token/metrics lines, compaction/harness notices, switch prompt, aborted-turn job output) through the block emitter without changing their content; verify a fixture turn produces one blank line between every block in `tests/display.test.ts`.
- [x] 1.3 Remove the ad-hoc `\r\n\r\n` after-turn padding in `src/main.ts` and emit the next prompt through the same block emitter; verify in `tests/main.test.ts` that exactly one blank line separates the last output block from the re-displayed prompt.
- [x] 1.4 Verify block spacing in `minimal` mode: update/add fixture assertions in `tests/display.test.ts` so timestamped tool and token lines are separated by exactly one blank line and no prose text is affected.

## 2. Assistant prominence and job roll-up

- [x] 2.1 Ensure the assistant answer is rendered as one contiguous, model-colored dominant block before support blocks and that support output (job roll-up, tool/token lines, metrics, notices) uses the existing command-gray styling without suppression; verify ANSI role codes in `tests/display.test.ts` (`model` for answer, `command` for support) and that piped output has zero escapes.
- [x] 2.2 Replace the visible job excerpt in `formatJobBlock` (`src/display.ts`) with a compact one-line roll-up carrying state, line/byte counts, log path and `bash read <pid>` hint, keeping terminal state and exit info; verify in `tests/display.test.ts` that no body lines appear while the log path and hint remain.
- [x] 2.3 Confirm the `[jobs]` history string, turn result, and private log keep the full job output unchanged after roll-up; verify via the existing history/result assertions and a `bash read`/log-path check in `tests/display.test.ts` and `tests/async-jobs.test.ts`.

## 3. Simple markdown formatting of assistant text

- [x] 3.1 Add a pure, bounded `renderMarkdown(text, color)` in `src/display.ts` that styles headings, bold, italic, inline code, fenced code blocks, and bullet/numbered lists with existing ANSI colors and resets, passes other syntax through verbatim, and returns raw text when `color` is false; verify each construct in `tests/display.test.ts`.
- [x] 3.2 Apply `renderMarkdown` to assistant text at its on-screen render sites in `src/repl.ts` without altering stored history, turn result, or `minimal` mode's hidden-prose rule; verify a markdown answer renders distinctly on TTY and stays byte-identical when piped in `tests/display.test.ts` and `tests/main.test.ts`.
- [x] 3.3 Harden the renderer against model-supplied control content: strip/escape ESC and ANSI sequences, never execute or fetch, cap input/output size; verify an ESC/ANSI/shell payload renders as inert text and history keeps the original in `tests/display.test.ts`.

## 4. Integration, docs, and regression

- [x] 4.1 Run the full suite (`bun test`) and typecheck (`bun run typecheck`), updating only the exact-output assertions in `tests/display.test.ts`, `tests/main.test.ts`, and `tests/opsx-agents.test.ts` that the new spacing/roll-up intentionally changes; verify all tests pass with no weakened content checks.
- [x] 4.2 Document the new output format in the README display/minimal-display sections (block spacing, assistant prominence, rolled-up job output, markdown formatting), noting piped output parity and unchanged status/prompt behavior; verify the documented commands and described behavior match the implementation.
- [x] 4.3 Verify status reporting (OSC 7501/OSC 0 and `status.json`), prompt bytes, config validation, and authorization flow are unchanged through a styled turn in `tests/status.test.ts` and `tests/opsx-agents.test.ts`.
