# Tasks

## 1. Canonical prompt ownership and rebuild
- [x]] 1.1 Replace create-only seeding of `~/.buddy/system.md` and `~/.buddy/agents/<id>.md` with atomic regeneration from canonical constants on every `ensureHome()`, with 0600 permissions and an explicit per-agent opt-out honored and reported; verify with a rebuild test that an edited/deleted built-in prompt is restored and an opted-out file is preserved with a notice.
- [x]] 1.2 Delete the legacy Plan/Do fold branch so generated prompts contain only canonical shared + agent text with no "You are Plan"/"You are Do", single-tool, or `/do`-only authorization lines; verify prompt-content tests assert clean identities for all four agents and a single shared rules block.

## 2. Separate user guidance and migration
- [x]] 2.1 Add `~/.buddy/agents/<id>.local.md` loading in `loadAgentPrompt()`/`refreshPrefix()`, appended beneath controlling rules and never overwritten; verify a custom local file survives rebuild and appears after the canonical agent prompt in composed requests.
- [x]] 2.2 Implement one-time legacy→local guidance migration that seeds only lines differing from the shipped stock Plan/Do templates and marks migration complete; verify tests for stock templates (no seeding) and custom legacy text (custom lines only, legacy files untouched, no repeat seeding).

## 3. Failure handling and compatibility
- [x]] 3.1 Remove the silent active fallback to legacy `system-plan.md`/`system-do.md` and report regeneration/read failures instead; verify a test where an unreadable built-in prompt produces an error and no legacy prompt text in the request.
- [x]] 3.2 Confirm config/auth formats, status `mode` values, `/plan`/`/do` aliases, and the switch handoff approval gate are unchanged; verify existing status, config, and handoff tests still pass.

## 4. Docs, reconciliation, and validation
- [x]] 4.1 Update README and `docs/agent-rollout.md` to describe rebuilt built-in prompts and local guidance, and document that `add-opsx-agents`'s "existing agent prompts are never overwritten" scenario is superseded with the required archive/sync order; verify docs match implemented behavior.
- [x]] 4.2 Run the full test suite and `openspec validate fix-agent-prompt-migration`; record results and confirm no legacy Plan/Do identity text appears in any generated prompt on a clean install and an upgraded install.

## Workflow follow-up

- Archive and sync this change after review; reconcile the `add-opsx-agents` delta before main-spec sync so "never overwrite agent prompts" and "rebuild built-in prompts" are not both present.
