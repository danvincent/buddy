# Tasks

## 1. Configuration: `display.mode`

- [x] 1.1 Add `DISPLAY_MODES = ["default", "minimal"]`, `DisplayMode`/`DisplayConfig` types, and optional top-level `display?: DisplayConfig` to `BuddyConfig` in `src/config.ts`; leave `DEFAULT_CONFIG` free of `display` so absent config stays `default`, and verify typecheck plus a fresh `ensureHome` fixture still writes a plain-compatible `config.json`.
- [x] 1.2 Validate `display.mode` in `validateConfig`: object-shaped `display`, string value restricted to `default|minimal`, visible error naming `display.mode` and both valid values for non-strings/unknown values; verify `loadConfig` accepts absent/`default`/`minimal` and rejects invalid fixtures before inference in `tests/config.test.ts`.

## 2. Minimal screen formatters and bash classification

- [x] 2.1 Add pure `classifyBash(operation, command?)` in `src/display.ts`: `status`/`read`/`cancel` → `read`; `execute` → `edit` for write-like commands (redirection `>`/`>>`, `tee`, `sed -i`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `chmod`, heredocs), otherwise `run`; verify read/run/edit and ambiguous-command cases in `tests/display.test.ts` without executing any command.
- [x] 2.2 Add `formatToolLine({ label, detail?, now? })` and `formatTokenLine({ inTok, outTok, estimated, now? })` in `src/display.ts`: ISO-8601 UTC `[<ts>]` prefix, safe fixed labels/details only, token line uses provider values or explicit `est` marking and omits tok/s, elapsed, and job count; verify exact content, no model text, no cursor/ANSI bytes when color is off, and `paint(..., "command", color)` coloring when on in `tests/display.test.ts`.

## 3. Repl wiring: minimal output at emission sites

- [x] 3.1 Add a `minimal` getter derived from `this.o.config.display?.mode === "minimal"` in `src/repl.ts` and gate only screen emissions in `turn`: streamed text deltas, `formatMetrics`, and the `formatJobBlock` observation block; keep history (`[jobs]` observation, assistant text), compaction notices, harness notices, errors, switch-approval prompt, and the exact turn result (including job-block text) unchanged; verify default mode output stays byte-identical in `tests/display.test.ts` and `tests/main.test.ts`.
- [x] 3.2 Emit one `formatToolLine` per tool call from `Repl.dispatch` in minimal mode using call metadata (`name`, `arguments`), with `bash` labels from `classifyBash`, `switch` labeled `switch`, and `pid=` detail for `execute` calls when a result supplies it; verify chronological bash read/edit/run and switch lines, no output body or log path, and no lines in default mode in `tests/display.test.ts`.
- [x] 3.3 Replace the gated default metrics line with one `formatTokenLine` per round in minimal mode using the existing `inTok`/`outTok`/`estimated` values; verify reported-vs-estimated content and absence of the default metrics line in `tests/display.test.ts`.
- [x] 3.4 Verify critical notices (harness stop, compaction, switch proposal, errors) remain visible in minimal mode and status reporting stays identical, in `tests/display.test.ts` and `tests/main.test.ts`.

## 4. Documentation and integration

- [x] 4.1 Document `display.mode` in `README.md` (config schema and a `Minimal display` section): valid values, default behavior, hidden prose with full history/turn result, timestamped tool/token lines, best-effort classification, preserved notices/status/prompt, and non-TTY plain output; verify examples match implemented config keys and behavior.
- [x] 4.2 Run `bun test` and `bun run typecheck`; verify end-to-end minimal-mode turn output contains only timestamped tool/token lines plus required notices, default-mode output is byte-identical to baseline, piped output has no ANSI, and `openspec validate minimal-display-mode` passes; record results in the completion report.
