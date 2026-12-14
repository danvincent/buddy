# Design

## Context

`src/repl.ts` has Plan/Do modes, user-only `/plan` and `/do`, explicit `userAuthorizedDo`, fresh mode history, roster injection, and status reporting. `src/config.ts` loads two models and two home prompt files; `src/providers.ts` advertises only bash, while `src/conversation.ts` batches tool dispatch. `src/main.ts` owns readline and drives turns. The completed but unarchived `add-buddy-repl` and `tighten-do-flow` deltas conflict with this change's four agents and two tools; coordinate archive order and reconcile their main specs before syncing this change rather than silently overwriting requirements.

## Goals / Non-Goals

**Goals:** Minimal prompt-based agents, no subagent processes; explicit, safe model-suggested Apply handoff; preserve user data and existing commands; keep OpenSpec CLI authoritative.

**Non-Goals:** Automatic Apply without user approval, archive/sync agents, generic agent plugins, background orchestration, filesystem sandbox, or transcript persistence.

## Decisions

### Agent identities and prompts

Use an explicit agent enum and four editable files `~/.buddy/agents/{explore,propose,update,apply}.md`; Propose is default. `/explore`, `/propose`, `/update [change]`, `/apply [change]` select agents; `/plan` and `/do` remain aliases. Explore investigates without implementing code or writing planning artifacts without explicit confirmation. Keep roster and one-shot explicit Apply handoff from `tighten-do-flow`, but stop if CLI state is blocked. Update preserves OPSX update's proposal-and-confirm cycle and cannot edit code. Agents are prompt selections, not concurrent LLM agents. Alternative: extend Plan/Do prompts with branching; rejected because their workflow boundaries differ.

Use a short shared `~/.buddy/system.md` for tool, safety, and approval rules and compose it once with only the selected agent's focused prompt. Read OPSX instructions on demand. Switching replaces the agent prompt, not shared rules, and requires no separate model call. The stable shared prefix may support provider caching but does not guarantee savings.

Existing `config.json` remains valid: Plan's provider/model/limits apply to Explore, Propose and Update; Do's apply to Apply. Optionally accept explicit per-agent overrides without overwriting existing config. Seed missing shared and agent prompt files atomically, never overwrite existing files; incorporate legacy custom Plan or Do prompt contents as subordinate guidance beneath controlling workflow rules, preserving originals. If conflicting guidance is detected, controlling authorization rules win and Buddy reports the conflict. CLI/status/prompt renderer show new names while preserving legacy mode values for external status consumers; document the mapping.

### Two model tools, one pending proposal

Advertise `bash` and a narrowly typed `switch` (`target: apply`, `change: nonempty name`) through existing adapters, preserving streamed call IDs and provider message order. The dispatcher must emit proper assistant tool-call records and one corresponding result per ID; current `toolResultsToMsg` combines tool results and loses IDs, so correcting that is in scope. Invalid, duplicate, partial, unsupported, or Explore- or Apply-origin switch calls return tool errors; do not infer authorization from assistant text or tool arguments. A single valid proposal per batch is allowed; if bash calls accompany it, finish the batch and wait locally for owned jobs to end before showing approval. Never cancel jobs implicitly to force a handoff.

On valid request, finish provider tool protocol, suspend agent continuation, and store a pending record bound to target name, resolved OpenSpec root/store and source agent in memory only. Show target and ask explicit yes/no; other input, rejection, EOF, interruption or agent selection cancels it. The user can retry after errors. No model response, repository text, or old approval can approve it. A switch request itself never enters Apply.

After yes, re-resolve context and store, ensure the same change remains unambiguous and no jobs run, rerun fresh apply instructions and status, and reject blocked, missing, invalid, failed, or already-complete state visibly. Only then change identity and model, reload current prompt, read CLI-returned context files, and start Apply automatically. Clear pending approval before execution. Fresh context is limited to authoritative handoff, selected change and approved user intent, not the full previous transcript; do not replay tool calls. Explicit `/apply` and `/do` are separate user authorizations and use the same readiness gate. Alternative: automatic switch from model tool; rejected because it transfers user authorization to model output.

### Status, UI, and efficiency

Update prompt labels and status context for new identities without leaking model/user content; retain external Plan/Do compatibility as above. Show approval prompt and blocked/idle/working states consistently; ensure piped input, keyboard interruption, and EOF cannot approve. Refresh change roster at selection and use bounded metadata, but never truncate required apply context or silently skip CLI-returned files. Existing active-job handling and bash tool behavior remain unchanged.

Measure representative end-to-end request count, provider-reported input tokens where available, and agent-switch latency against the current Plan/Do baseline on the same fixtures/environment. Report measurements and methodology rather than promising a fixed speedup; preserve required context and approval boundaries even when they cost extra requests.

## Risks / Trade-offs

- [Bash has user permissions] → Agent boundaries remain prompt/workflow constraints, not a sandbox; disclose this.
- [User-edited legacy prompt conflicts] → Preserve files; use new controlling rules above legacy guidance and report conflicts.
- [Store or change changes after approval] → Bind and revalidate root, store, change and fresh apply state; fail closed.
- [Tool batches and streaming differ by provider] → Fixture-test mixed, multiple, incomplete and interrupted calls with IDs; never execute partial arguments.
- [Unarchived earlier deltas conflict] → Reconcile their specs and archive ordering before syncing this change.

## Migration Plan

First startup creates only missing shared and agent prompts with private permissions; existing config, prompts, and logs remain untouched. Existing `/plan` and `/do` aliases and status consumers continue to work. Rollback retains original files and configuration; remove no user data. Update README and usage instructions alongside tests.
