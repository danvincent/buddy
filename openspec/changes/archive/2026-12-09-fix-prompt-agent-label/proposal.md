# Proposal

## Why

Buddy now runs four OPSX agents (Explore, Propose, Update, Apply), but the styled REPL prompt still renders the legacy compatibility mode label — it shows `PLAN` (or `DO`) instead of the active agent. `renderPrompt` already knows how to label the agent when given one, but `promptFromRepl` never passes `repl.agent`, so the renderer falls back to the mode-based `PLAN`/`DO` text. This contradicts the agent-identity work in `add-opsx-agents` and `fix-agent-prompt-migration` and misleads the user about which agent is active.

## What Changes

- Pass the selected agent identity (`repl.agent`) from `promptFromRepl` into `renderPrompt` so the styled prompt labels the active agent.
- Make the styled mode block derive from the agent identity only (`EXPLORE` / `PROPOSE` / `UPDATE` / `APPLY`) and remove the legacy `PLAN`/`DO` fallback path, so a styled prompt can never render a compatibility mode label.
- Keep `plain` style and non-TTY prompt bytes byte-identical to `buddy(<mode>)> ` (external compatibility).
- Update prompt and REPL tests to assert agent labels, and document the behavior in the README prompt-style section.
- Reconcile the still-unarchived `add-glyph-prompt` `prompt-style` delta, whose scenarios assert `PLAN`/`DO` labels.

No config, auth, status-file, tool, or handoff behavior changes.

## Capabilities

### New Capabilities

- `prompt-style`: the styled REPL prompt's blocks, including a label block that identifies the active agent (`EXPLORE` / `PROPOSE` / `UPDATE` / `APPLY`) instead of a legacy `PLAN`/`DO` compatibility label; plain and non-TTY behavior stay byte-identical to `buddy(<mode>)> `. This capability currently exists only as a delta in the unarchived `add-glyph-prompt` change, which has no main spec yet; this delta carries the reconciled agent-label behavior and `add-glyph-prompt`'s `PLAN`/`DO` label scenarios must be reconciled before that change syncs, in the same way `add-opsx-agents` is reconciled with `fix-agent-prompt-migration`.

### Modified Capabilities

None. The main spec inventory contains only `agent-status-reporting`, which is unaffected; the external `plan`/`do` status compatibility labels are unchanged.

## Impact

- `src/main.ts` — `promptFromRepl` passes the agent identity to the renderer.
- `src/prompt.ts` — `RenderPromptInput` and label derivation; legacy mode-label fallback removed for styled prompts.
- Tests — `tests/main.test.ts`, `tests/prompt.test.ts`: mode-label assertions become agent-label assertions; plain/non-TTY byte-identity retained.
- Docs — `README.md` prompt-style section; note the reconciliation order relative to `add-glyph-prompt` in the rollout notes.
