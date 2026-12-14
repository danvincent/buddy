# Design

## Context

See `proposal.md` for motivation. `src/config.ts` holds canonical prompt strings and `ensureHome()` seeds `~/.buddy/system.md`, `~/.buddy/agents/<id>.md`, and the legacy `system-plan.md`/`system-do.md`. Its legacy-fold branch appends the **entire** Plan/Do file (including stock boilerplate "You are Plan/Do", "exactly one tool", `/do` authorization) beneath a "Custom guidance" section of each built-in agent prompt, and `put()` never overwrites. `src/main.ts` calls `ensureHome()` at startup and `src/repl.ts` `refreshPrefix()` composes the shared prompt + one agent prompt. Upgraded installs therefore keep contaminated prompts. `add-opsx-agents`, which introduced these files and the "existing agent prompts are never overwritten" requirement, is implemented but unarchived; reconcile that delta before syncing.

## Goals / Non-Goals

**Goals:**
- Make built-in shared/agent prompts Buddy-owned and self-healing on every rebuild, while keeping user-authored guidance durable and distinct.
- Ensure the effective prompts of all four agents carry the right identity and workflow boundary with no legacy Plan/Do text.
- Migrate custom legacy guidance exactly once, using the shipped legacy defaults as the baseline for "custom".

**Non-Goals:**
- Changing config/auth formats, status `mode` values, aliases, commands, provider behavior, or the handoff/approval flow.
- Rewriting or deleting legacy `system-plan.md`/`system-do.md` (kept for rollback).
- Changing how `bash` jobs or agent-switch handoff work.

## Decisions

1. **Canonical prompts win; built-in files are regenerated on every `ensureHome()`.** Replace `put()` (create-only) for `system.md` and `agents/<id>.md` with an atomic private-permission write of the canonical constant. `ensureHome()` runs at startup, so a rebuild fixes stale/contaminated prompts and respects an explicit opt-out marker for a specific agent prompt (reported in status). Alternative: keep create-only seeding and add a repair command — rejected because upgrades must self-heal without a manual step, and the user confirmed built-in agents may be overwritten on rebuild.

2. **Remove the legacy-fold from built-in prompts.** Delete the `legacyPlan`/`legacyDo`/`legacyFor` branch in `ensureHome()`. The shared prompt holds tool/safety/approval rules; each agent prompt contains only its own workflow boundary, so no Plan/Do identity or single-tool text appears.

3. **Separate user customization into `~/.buddy/agents/<id>.local.md`.** These files are never overwritten and are read by `loadAgentPrompt()`/`refreshPrefix()` and appended under the controlling rules. One-time migration compares legacy file content against the stock templates (`prompts/system-plan.md`, `prompts/system-do.md` / the `PLAN_PROMPT`/`DO_PROMPT` constants); only lines absent from the template are seeded into Explore/Propose/Update (from Plan) and Apply (from Do), with a marker so migration never repeats. If a local file already exists, leave it untouched. Alternative: keep appending custom text inside the built-in file — rejected because rebuilding would destroy it.

4. **Fail loudly on prompt errors.** If a built-in prompt cannot be regenerated or read, report the error and abort the active request rather than falling back to `loadPrompt(home, "plan"|"do")`. Keep the legacy-file fallback only for the explicitly documented rollback path, not as an active substitute.

5. **Reconcile the unarchived delta.** This change supersedes `add-opsx-agents`'s "existing agent prompts are never overwritten" scenario; record the replacement in `docs/agent-rollout.md` and update that delta's scenario or archive order so main specs do not carry contradictory requirements.

## Risks / Trade-offs

- [Rebuild overwrites hand-edited built-in prompt files] → opt-out marker for a specific agent plus the dedicated `.local.md` guidance file preserve customization; startup reports when a customized built-in is in use.
- [Migration misclassifies stock legacy text as custom] → compare against the exact shipped template bytes and only then seed diff lines; add tests for stock and genuinely customized legacy files.
- [Legacy fallback silently returns Plan/Do prompts] → remove the silent fallback path and add a test that a failed regeneration surfaces an error instead of legacy text.
- [Spec conflict if `add-opsx-agents` syncs unchanged] → reconcile its delta before sync; document the required order in the rollout notes.

## Migration Plan

1. Add canonical regen for `system.md` and `agents/<id>.md` with opt-out and private permissions; remove legacy-fold from built-in prompts.
2. Add `.local.md` guidance loading, append beneath controlling rules, and one-time legacy→local guidance seeding keyed on a migration marker.
3. Remove active legacy fallback; report regeneration/read failures.
4. Update tests for rebuild, opt-out, stock vs. custom legacy files, local guidance preservation, and failure reporting; update README and rollout reconciliation notes.
5. Rollback: restore the previous `src/config.ts` and reinstall; legacy files are untouched so old installations still work.

## Open Questions

None.
