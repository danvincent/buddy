# Design

## Context

Buddy's user commands are `/explore`, `/propose`, `/update`, `/apply` (plus `/plan`, `/do` aliases), handled in `src/repl.ts` `handleCommand`. `/apply` calls `selectAgent("apply", change)`, which records `userAuthorizedDo`, preloads `applyHandoff` context, and returns to the prompt; the next user turn implements immediately — there is no second approval. The only approval gate is the `switch` tool proposal (`handleApproval`), which still requires an explicit yes. The shipped agent prompts in `src/config.ts` and the discoverable skill files under `.pi/skills/` currently reference `/opsx-apply` and tell the model to ask the user to run it / approve again. `STATUS_MSG.awaitingAuth` in `src/status.ts` is emitted by `selectAgent` on a blocked `/do`, producing a misleading "awaiting authorization" state. See proposal.md - Why.

## Goals / Non-Goals

**Goals:**
- Make every shipped prompt, skill, and doc reference real Buddy commands and the correct, single-authorization handoff.
- Remove the "second approval" instruction and correct the blocked-apply status to name the blocker.

**Non-Goals:**
- Changing the `switch` tool's explicit-yes approval boundary (keep it exactly as is).
- Changing command parsing, tool schemas, config format, or prompt rendering.
- Renaming or removing `/apply`, `/do`, or any agent identity.

## Decisions

**Text-only correction, no new runtime flow.** The runtime already implements the desired behavior (one authorization via `/apply`, auto-start on switch approval). Only narrative text and one status message are wrong. Alternative: adding a new approval command/flow — rejected because it would add friction, not remove it.

**Replace `/opsx-*` references everywhere in shipped guidance.** Update `src/config.ts` agent prompts and all `.pi/skills/openspec-*.md` handoff/command text to `/apply`, `/propose`, `/update`, `/explore`, and describe the two real paths (`switch` tool with yes, or direct `/apply`). Alternative: leaving skill files untouched — rejected because agents discover and read them, so stale text would keep producing inconsistent responses.

**Keep `awaitingAuth` for the switch proposal; add a distinct blocked-apply message.** Replace the `selectAgent` blocked report with a fixed `STATUS_MSG.handoffBlocked`-style message ("handoff blocked — no implementation started"). Update `STATUS_MSG` and the fixed-vocabulary tests/docs accordingly. Alternative: reusing "awaiting authorization" for both — rejected as the source of the confusion.

**BREAKING but text-only.** The exact string `STATUS_MSG.awaitingAuth` changes; consumers keying on that literal must update, but the state/kind vocabulary and status-file schema are unchanged. Documented in proposal.

## Risks / Trade-offs

- External observers may match the old fixed string → Mitigation: note the text change in proposal/docs; keep the enum key but change its value, or introduce a clearer key while retaining `approvalWaiting` for switch (choose during implementation, tests pin the value).
- Over-broad text replacement could alter intended `/opsx-*` CLI docs → Mitigation: limit edits to shipped agent prompts, skill handoff text, and the specific docs named in proposal; verify with tests.

## Migration Plan

No config or file migration. Rebuild regenerates prompts from canonical definitions, so editing `src/config.ts` is sufficient. Rollback is reverting the text and status message.

## Open Questions

None that affect specs or tasks.
