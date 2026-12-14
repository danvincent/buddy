# Proposal

## Why

`add-opsx-agents` defined four distinct agents, but an upgraded installation still runs with legacy Plan/Do identities: `ensureHome()` folds the whole `system-plan.md`/`system-do.md` bodies into each built-in agent prompt and never refreshes those files, so the effective prompts say "You are Plan"/"You are Do", describe one tool, and reference `/do` authorization. Built-in prompts must be Buddy-owned and regenerated on rebuild so the separation actually takes effect and upgrades self-heal.

## What Changes

- Treat the shared prompt (`~/.buddy/system.md`) and the four built-in agent prompts (`~/.buddy/agents/{explore,propose,update,apply}.md`) as generated assets: regenerate them from canonical definitions on every startup/rebuild, overwriting stale or contaminated content with private permissions.
- Remove the migration path that copies legacy `system-plan.md`/`system-do.md` text into built-in agent prompts. Legacy files stay on disk for rollback but no longer feed active prompts; a failed prompt rebuild must be reported instead of silently falling back to Plan/Do prompts.
- Keep genuine user customization in dedicated, never-overwritten per-agent guidance files (`~/.buddy/agents/<id>.local.md`), appended beneath the controlling rules. Migrate only genuinely custom legacy lines, one time, using the stock legacy templates as the baseline.
- Leave config, auth, status `mode` values, `/plan` and `/do` aliases, and the Propose/Update-to-Apply handoff unchanged.

## Capabilities

### New Capabilities

- `agent-prompt-bootstrap`: Ownership, regeneration on rebuild, prompt content boundaries, and the separation between built-in prompts and user-owned guidance for OpenSpec agents.

### Modified Capabilities

- None. Main specs currently cover only `agent-status-reporting`; the `opsx-agent-workflow` delta in the unarchived `add-opsx-agents` change must be reconciled before its sync so the old "existing agent prompts are never overwritten" scenario does not conflict with this capability.

## Impact

- `src/config.ts`: canonical prompt constants, `ensureHome()` seeding/regeneration, removal of legacy-fold logic and active-prompt fallback, legacy-to-local guidance migration.
- `src/main.ts` (startup calls `ensureHome`) and `src/repl.ts` (`refreshPrefix` composition) remain wired but may need small adjustments to read canonical prompts plus user guidance.
- Tests: `tests/opsx-agents.test.ts`, `tests/config.test.ts`, `tests/conversation.test.ts` (legacy preservation/folding assertions change).
- Docs: `README.md` and `docs/agent-rollout.md` reconciliation notes. No config, provider, auth, or status-file format changes.
