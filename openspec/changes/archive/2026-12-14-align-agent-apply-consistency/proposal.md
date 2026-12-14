# Proposal

## Why

Buddy's shipped agent prompts and skill files tell the model to hand off with `/opsx-apply <change>` and to wait for another approval, but the actual REPL command is `/apply <change>` and it is already an explicit user authorization — there is no second approval step. This mismatch makes agent output inconsistent with Buddy's commands and can leave the model waiting for confirmation that will never come, stalling work. Aligning the prompts, skill handoff text, and status language with the real commands/flow removes the confusion.

## What Changes

- Replace `/opsx-apply` (and other `/opsx-*` workflow-command references) with Buddy's real user commands (`/apply`, `/propose`, `/update`, `/explore`) in the shipped Propose/Update/Explore agent prompts (`src/config.ts`) and in the OPSX skill files that agents discover (`openspec-explore`, `openspec-propose`, `openspec-update-change`, `openspec-apply-change`, plus archive/sync references as needed).
- Correct Propose/Update handoff instructions: the handoff is the minimal `switch` tool (which still requires the user's explicit `yes`), or the user directly runs `/apply <change>` — which is itself the explicit authorization: it switches to Apply and preloads the change's context immediately, and the user's next instruction starts implementation with no second approval. Prompts and skills must not instruct the model to ask the user to approve again after `/apply`.
- Update the `/apply` blocked status message and docs so a blocked apply reports a blocker (no implementation started), not "awaiting authorization" — the user has already authorized via `/apply`. Keep the genuine approval-waiting state for the `switch` tool proposal only.
- **BREAKING (text-only)**: the exact fixed status string `STATUS_MSG.awaitingAuth` (currently `awaiting authorization`) is replaced by a blocked/handoff-blocked message; fixed-vocabulary tests and docs referencing it change accordingly. No command, API, or on-disk format changes.

## Capabilities

### New Capabilities
<!-- No new capability: this corrects existing behavior/text. -->

### Modified Capabilities
- `opsx-agent-workflow`: agent prompts/skills reference real `/apply` (not `/opsx-apply`) and describe the correct handoff/authorization flow.
- `change-handoff`: `/apply <change>` preloads context immediately and the next instruction starts implementation with no second approval; blocked state is reported as a blocker, not pending authorization.
- `agent-switch-handoff`: skill/handoff text consistently names `/apply` and the `switch` tool approval, with no extra approval after `/apply`.
- `agent-status-reporting`: the blocked `auth` message for a `/do`/`/apply` action names the blocker, not "awaiting authorization"; approval-waiting remains only for `switch`.

## Impact

- `src/config.ts` (shipped agent prompt text), `.pi/skills/openspec-*.md` (skill handoff text), `src/status.ts` (`STATUS_MSG`), `src/repl.ts` (selectAgent blocked-state message), `README.md`, `docs/agent-rollout.md`, `docs/protocols.md`, and tests (`opsx-agents`, `status`, `main`, `guidance`).
- Agent behavior becomes consistent with Buddy's commands; no change to the `switch` tool's approval requirement, tool schemas, config format, or prompt rendering.
