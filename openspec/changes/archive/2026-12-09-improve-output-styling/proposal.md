# Proposal

## Why

The REPL now has a lightweight display layer (`src/display.ts` colors/blocks, `src/prompt.ts` styled prompt, `src/main.ts` readline ownership) that came out of `add-buddy-repl`, but screen output still reads as a stream: model prose, job blocks, metrics, tool lines and notices each use different newline conventions (`\n`, `\n\n`, `\r\n\r\n`), job output dumps multi-line excerpts, and assistant markdown is printed as flat text. The result is hard to scan exactly when the agent is doing the most work.

## What Changes

- Establish one screen-output path that emits each visible item as a **neat block**, with **exactly one blank line** between consecutive blocks in both `default` and `minimal` display modes, including the prompt after a turn. No cursor movement, alternate screen, or rewriting of printed lines.
- Give outputs a clear prominence hierarchy: **assistant text is the most prominent block**; job/log output is **rolled up** into a compact, dim summary (state, counts, log path, `bash read` hint) instead of a visible multi-line excerpt; tool/token lines, metrics, and harness notices stay small and dim but remain visible.
- Apply **simple markdown formatting** to assistant text wherever it is rendered on screen: headings, bold/italic, inline code, fenced code blocks, and bullet/numbered lists become visually distinct using the existing color vocabulary. Model text stays data: no raw ANSI passthrough, no execution, no unbounded expansion.
- Keep the current information contracts intact: full assistant text, job output, and log paths stay in history, the turn result, and private logs; piped output keeps identical content with zero ANSI sequences; status reporting (OSC 7501 / OSC 0, `status.json`), prompt style, tools, and authorization are untouched.
- Build on the existing lightweight display layer; no full-screen TUI framework, no alternate screen, and no new runtime dependency unless a small one measurably keeps startup and piped output unchanged (per the `repl-display` design).

## Capabilities

### New Capabilities
- `session-output-formatting`: On-screen presentation rules for Buddy's session — one-blank-line block spacing across display modes, assistant-first prominence, rolled-up/dim job output, and bounded simple markdown formatting of assistant text.

### Modified Capabilities
None. The related `repl-display` capability has not been synced into main specs yet, so the job-rollup behavior is captured as an added requirement of `session-output-formatting` rather than as a delta against a nonexistent base. No requirement in the synced `agent-status-reporting` capability changes.

## Impact

- Code: `src/display.ts` (spacing/block helpers, markdown formatter, rolled-up job block), `src/repl.ts` (route all screen emissions through the block emitter), `src/main.ts` (prompt/turn spacing, remove ad-hoc `\r\n\r\n`).
- Tests: `tests/display.test.ts`, `tests/main.test.ts`, and minimal-mode cases in `tests/display.test.ts` / `tests/opsx-agents.test.ts` for spacing, prominence, rollup, markdown safety, and byte-identical piped output.
- Docs: README display/minimal-display sections; no config schema change is planned.
- Compatibility: streamed prose remains hidden in `minimal` mode (its documented contract); markdown formatting applies to assistant text that is rendered on screen. History, turn results, logs, status reporting, prompt bytes, and authorization rules are unchanged. No new dependency is required for the proposed approach.
