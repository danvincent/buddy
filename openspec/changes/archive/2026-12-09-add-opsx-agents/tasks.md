# Tasks

## 1. Agent identity and configuration

- [x] 1.1 Introduce Explore, Propose, Update, and Apply identities and map existing Plan/Do model settings without overwriting config; verify old and new configurations select the intended provider and model.
- [x] 1.2 Seed private `~/.buddy/system.md` and `~/.buddy/agents/` prompts without overwriting existing files, incorporating customized legacy prompts beneath controlling rules; verify fresh, customized, conflicting, and repeated-start fixtures.
- [x] 1.3 Add `/explore`, `/propose`, `/apply`, and `/update` with `/plan` and `/do` aliases, change selection, fresh prompt context and active-job guard; verify command, roster, and legacy behavior tests.
- [x] 1.4 Update prompt and status labels while preserving external Plan/Do status compatibility; verify TTY, piped, status-file and existing observer fixtures, and document the mapping.
- [x] 1.5 Compose one stable shared system prefix with only the selected agent prompt, without a separate switch model call; verify prompt snapshots and that switches do not duplicate shared instructions.

## 2. OPSX workflow boundaries

- [x] 2.1 Write focused Explore, Propose and Update prompts based on project OPSX workflows, including context/store resolution and confirmation for planning writes; verify Explore does not edit code, Propose stays planning-only, and rejected revisions are not written.
- [x] 2.2 Wire Apply to fresh CLI apply instructions and all returned context files, preserving explicit `/do` and `/apply` authorization and blocked-state handling; verify ready, blocked, missing-root, store-backed, and no-change fixtures.
- [x] 2.3 Document agent commands, prompt locations, model mapping, migration and the unsandboxed bash limitation; verify examples and existing customization preservation.

## 3. Switch proposal and approval

- [x] 3.1 Expose only `bash` and the minimal `switch` schema through supported provider adapters; verify request snapshots and complete, split, malformed, unknown, and interrupted streamed calls.
- [x] 3.2 Preserve assistant tool-call records and one matching result per provider call ID, including mixed bash/switch batches; verify multi-call ordering and no partial-call execution in provider fixtures.
- [x] 3.3 Implement one pending, target-bound switch proposal with explicit yes/no user approval and pause the agent loop; verify valid, duplicate, invalid, Explore- and Apply-origin, rejection, cancellation, EOF and interruption scenarios without code edits before approval.
- [x] 3.4 Revalidate change, root/store, jobs, status and apply instructions after approval before starting Apply; verify blocked, already-complete, changed target/store, missing CLI, and active-job cases fail closed, then verify approved ready handoff starts without another user prompt.
- [x] 3.5 Document the approval flow and cancellation behavior; verify examples and ensure status reporting shows approval waiting and failure without exposing private data.

## 4. Integration

- [x] 4.1 Run typecheck and full test suite; verify a controlled Propose → switch → user approval → Apply session and an Update → switch → rejection session, including matching tool IDs and no implementation before approval.
- [x] 4.2 Verify migration from an existing customized installation and `/plan`/`/do` compatibility end to end; record test results and reconcile conflicting unarchived earlier capability deltas before spec sync.
- [x] 4.3 Compare representative request counts, provider input tokens when available, and agent-switch latency against the current Plan/Do baseline using the same fixtures and environment; record results and methodology without claiming unmeasured savings.
