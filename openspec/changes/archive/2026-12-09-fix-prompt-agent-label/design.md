# Design

## Context

See `proposal.md` for motivation; the behavioral contract is in `specs/prompt-style/spec.md`. `src/prompt.ts` `renderPrompt` already computes a label as `input.agent ? input.agent.toUpperCase() : (mode === "plan" ? "PLAN" : "DO")`, and `RenderPromptInput` already declares an optional `agent: AgentId`. But `src/main.ts` `promptFromRepl` never supplies `agent`, so every styled prompt takes the fallback and shows `PLAN`/`DO`. `Repl` already tracks `agent` (`explore|propose|update|apply`) and sets `mode` (`plan|do`) as a compatibility alias in `selectAgent`.

## Goals / Non-Goals

**Goals:**
- Styled TTY prompts label the active agent and never show a legacy mode label.
- Plain and non-TTY prompt bytes stay exactly `buddy(<mode>)> `.

**Non-Goals:**
- Changing config/auth/status formats, the `plan`/`do` external compatibility mode, agent commands, tool schemas, or the handoff/approval flow.
- Reworking prompt blocks, colors, glyphs, truncation, or separator — those stay as defined by `add-glyph-prompt`.
- Editing implementation code (this change's Apply phase does that).

## Decisions

1. **Thread `repl.agent` through `promptFromRepl`.** Pass `agent: o.repl.agent` into `renderPrompt`. This reuses the already-declared field and the existing `toUpperCase()` label logic; no new identity source is introduced. Alternative: derive the label in `main.ts` and pass a precomputed string — rejected because it duplicates label logic and leaves the renderer's fallback reachable.

2. **Remove the mode-label fallback in `renderPrompt`.** Make the styled label depend only on the agent: `input.agent.toUpperCase()`, with no `PLAN`/`DO` branch. Styled prompts are always rendered from `promptFromRepl` with the agent present (startup defaults to `propose`), so removing the fallback cannot produce an empty label in practice. Keep the optional `agent` field typed but require it for styled renders; plain/non-TTY renders return before label derivation and are unaffected. Alternative: keep the fallback as a safety net — rejected because it is exactly the path that reintroduces the wrong label and the spec forbids a mode fallback for styled output.

3. **Keep `mode` in `RenderPromptInput` solely for plain/non-TTY bytes.** The external compatibility label remains the source for `buddy(<mode>)> `; it no longer participates in styled labels. Tests must assert both paths independently.

4. **Reconcile the `add-glyph-prompt` delta.** That change's `prompt-style` scenarios assert `PLAN`/`DO` labels; they cannot both sync unchanged with this behavior. Record in the rollout/reconciliation notes that this change's `prompt-style` delta supersedes those label assertions, mirroring the `add-opsx-agents`/`fix-agent-prompt-migration` reconciliation, before `add-glyph-prompt` syncs.

## Risks / Trade-offs

- [Callers outside `promptFromRepl` render styled prompts without an agent] → only `promptFromRepl` is used in the app; tests construct `RenderPromptInput` directly and must be updated to supply `agent`. A missing agent on a styled render yields an empty label; add a test that all styled render paths pass an agent.
- [Legacy observer expectations of `PLAN`/`DO` on screen] → status `mode` and plain prompt bytes are unchanged; only the styled UI label changes, which is the intended fix.
- [Stale `add-glyph-prompt` delta syncs first] → document the reconciliation order; validation of this change confirms the new scenarios, and sync order is a rollout concern, not code.

## Migration Plan

1. Pass the agent through `promptFromRepl`; simplify `renderPrompt`'s label derivation and its input type.
2. Update `tests/prompt.test.ts` and `tests/main.test.ts` to assert agent labels and the absence of `PLAN`/`DO` in styled output, while preserving plain/non-TTY byte-identity checks.
3. Update `README.md` prompt-style section and the rollout notes with the reconciled label behavior and sync order.
4. Run typecheck, full test suite, and `openspec validate fix-prompt-agent-label`. No config/auth migration or rollback data changes; reverting the two source edits restores prior behavior.

## Open Questions

None.
