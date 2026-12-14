# Tasks

## 1. Config support for maxAgentTurns

- [x] 1.1 Add `maxAgentTurns?: number` to `BuddyConfig` and `DEFAULT_CONFIG.maxAgentTurns = 100` in `src/config.ts`, and add validation in `validateConfig` that rejects non-integers and values < 1 with an error naming `maxAgentTurns`; verify with `tests/config.test.ts` cases for default (absent → 100), explicit positive values, and invalid values (`0`, `-1`, `"many"`, `10.5`) failing before inference via `bun test tests/config.test.ts`.

## 2. Use the configured limit in the agentic loop

- [x] 2.1 In `src/repl.ts`, resolve the limit at the start of `Repl.turn` (`this.o.config.maxAgentTurns ?? DEFAULT/MAX_AGENT_TURNS` value 100) while keeping `MAX_AGENT_TURNS` exported as the default constant for compatibility, replace the hardcoded comparison and stop-notice number with that resolved value, and keep the stalled-round check first so it still wins on ties; verify with a `tests/repl`/`tests/main` test that a low configured limit (e.g. 3) stops with a notice containing `3` and that a successful early answer is unaffected (`bun test`).

## 3. Docs, integration, and validation

- [x] 3.1 Update `README.md` config schema and the agentic-loop description (`100-round backstop`) to document `maxAgentTurns`, its default, positive-integer validation, and that stalled-round detection is separate and unchanged; verify the documented example matches `DEFAULT_CONFIG`.
- [x] 3.2 Run the full suite (`bun test`), typecheck (`bun run typecheck`), and `openspec validate configurable-max-iterations --strict`; verify all pass with no regressions to plain/piped prompt bytes or status reporting.
