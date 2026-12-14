# Proposal

## Why

Buddy's Plan/Do split does not distinguish creating a change from revising one. Dedicated OPSX agents can preserve those different workflow boundaries while making a safe handoff to implementation easier.

## What Changes

- Replace the two mode identities with four prompt-based agents: Explore, Propose, Update, and Apply. Compose an editable shared `~/.buddy/system.md` with the selected prompt from `~/.buddy/agents/`.
- Mirror OPSX explore, propose, update, and apply semantics, including OpenSpec CLI state, store/root resolution, artifact dependencies, and user approval before artifact revisions. Explore investigates without implementing code.
- Add one minimal model-visible `switch` tool alongside `bash`: Propose or Update may suggest Apply for a specific change; only an explicit user approval switches and starts Apply.
- Preserve existing `/plan` and `/do` commands as aliases for Propose and Apply; add explicit agent commands. Preserve existing config and user-edited prompts during migration.
- Recheck apply readiness, change identity and active jobs at approval; reject or cancel stale and unsafe proposals without executing project changes.

## Capabilities

### New Capabilities

- `opsx-agent-workflow`: Four OPSX agents, shared and agent-specific prompts, workflow boundaries, and migration from Plan/Do.
- `agent-switch-handoff`: Validated, user-approved model-proposed handoff into Apply.

### Modified Capabilities

None. Main spec inventory is empty. The unarchived `add-buddy-repl` and `tighten-do-flow` deltas describe the earlier two-mode, single-tool behavior; this change intentionally supersedes those contracts and their migration must be reconciled before archive.

## Impact

REPL and command dispatch, provider tool schema and call handling, config/prompt initialization, status and display mode labels, docs and tests all change. Existing per-mode models map Plan to Explore/Propose/Update and Do to Apply; existing files are not overwritten. Archive/sync agents and autonomous execution without approval are out of scope. Bash remains unsandboxed: prompt boundaries are not filesystem security isolation.
