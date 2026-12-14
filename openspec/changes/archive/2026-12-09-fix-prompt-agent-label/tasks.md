# Tasks

## 1. Agent label in styled prompt

- [x] 1.1 Pass the selected agent into the renderer: `promptFromRepl` supplies `agent: o.repl.agent` to `renderPrompt`, and `renderPrompt` derives the styled label from the agent only (`EXPLORE`/`PROPOSE`/`UPDATE`/`APPLY`) with no `PLAN`/`DO` fallback for styled output, while plain and non-TTY bytes remain `buddy(<mode>)> `. Verify with prompt tests that a default styled render reads `PROPOSE`, that supplying each agent id yields its uppercase label, that no styled output contains `PLAN` or `DO`, and that plain/non-TTY output stays byte-identical.

## 2. Prompt and REPL tests

- [x] 2.1 Update `tests/prompt.test.ts` to supply an agent on styled renders and assert agent labels plus absence of legacy mode labels, keeping block-order, colors/resets, glyph-isolation, truncation, and secret-free assertions intact; verify the full prompt suite passes with `bun test`.
- [x] 2.2 Update `tests/main.test.ts` so the styled-prompt switch test drives `/explore`, `/propose`, `/update`, and `/apply` and asserts the label follows the active agent with no `PLAN`/`DO`, while the plain and non-TTY tests still assert exact `buddy(plan)> `/`buddy(do)> ` bytes and that prompt bytes never enter `onOutput`; verify the tests pass.

## 3. Documentation and reconciliation

- [x] 3.1 Update the `README.md` prompt-style section to state that the styled label names the active agent (`EXPLORE`/`PROPOSE`/`UPDATE`/`APPLY`) and that plain/piped bytes keep the `plan`/`do` compatibility mode; verify the documented behavior matches the implemented prompt.
- [x] 3.2 Record in `docs/agent-rollout.md` that this change's `prompt-style` delta supersedes `add-glyph-prompt`'s `PLAN`/`DO` label scenarios and must be reconciled before `add-glyph-prompt` syncs; verify the note names both changes and the required order.

## 4. Validation

- [x] 4.1 Run `bun run typecheck` and the full `bun test` suite, and `openspec validate fix-prompt-agent-label`; verify all pass with no type errors, no failing tests, and a valid change.
