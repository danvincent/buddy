# Design

## Context

See proposal.md for motivation and specs/ for behavior contracts. Inspection found only OpenSpec config and generated .pi/.opencode propose/apply integrations; no source, manifests, tests, AGENTS.md, or existing capability specs. Config selects spec-driven and supplies no additional project context. Existing generated workflows already define root/store resolution, artifact dependency closure, explicit planning stop, fresh apply context, and checkbox verification. Buddy will preserve those contracts rather than fork OpenSpec's artifact engine.

## Goals / Non-Goals

**Goals:** A small executable with one conversation loop, two prompt modes, direct hosted and local inference, and one asynchronous tool. Favor Bun built-ins for fetch, terminal input, subprocesses, files, and tests. Make performance claims measurable through request fixtures and a tiny benchmark.

**Non-Goals:** No additional agent CLI, provider SDK framework, autonomous subagents, security sandbox, skill installer, auto-archive, persistent session resume, or silent context trimming. The TUI may own input, but no heavy full-screen framework that harms startup latency or breaks piped output. Support existing standard skills now; defer marketplace/install features, not skill loading.

## Decisions

### 1. TypeScript on Bun; small modules rather than a framework

Use a Bun executable and modules for REPL/conversation, config/auth/providers, bash jobs, and guidance. Use JSON config and credentials, bundled default markdown prompts, and Bun tests. Add a small YAML parser only if no suitable built-in is available for standard SKILL.md frontmatter; do not pretend regex supports general YAML. Alternatives: Node is viable but Bun combines runtime, tests, and packaging; a full agent SDK introduces unwanted tool and lifecycle surfaces.

Initialize ~/.buddy with mode 0700 and files at 0600 using exclusive creation; never overwrite existing prompts. Config contains plan/do provider, model, and context-token limit. No guessed model defaults: first setup asks for selections and validates them. Credentials live separately in auth.json and are updated atomically. Reload config and the selected prompt at mode boundaries. Skills directory is optional and missing directories are normal.

### 2. Direct provider adapters with one internal message format

Use fetch and streaming response parsers, normalizing text, complete tool calls, usage, and errors into the conversation loop. Implement only protocols needed by configured Copilot, OpenCode Zen/Go, and local Unsloth models; do not build a universal provider/plugin layer. Model selection stays explicit. Adapters preserve provider tool-call IDs and proper tool-response ordering.

Copilot: handle GitHub device authorization in Buddy, respect slow_down, denial and expiry, retain the granted credential privately, and obtain/refresh inference credentials according to the current Copilot protocol. OpenCode Zen/Go: accept masked API-key entry via /login and use direct hosted endpoints with required headers. No shell commands containing credentials, and no agent CLI invocation. Do not export stored credentials to child job environments. Normal diagnostics redact auth headers and known secrets. Arbitrary shell access can still read user-owned files; this is not credential isolation from the model.
Local Unsloth: configurable base URL (default `http://localhost:8888`), model (`unsloth/Qwen4-35B-A3B-GGUF`), key from `UNSLOTH_API_KEY` with stored-credential fallback, assuming OpenAI-compatible `/v1/chat/completions`; same SSE/tool normalization path, no session headers, no login flow. Verify the chat path against the running endpoint at apply time.

Provider endpoint, device client registration, headers, and model-specific streaming formats are externally maintained facts, not established by this repository. Before coding each adapter, verify current provider documentation and permitted account access, record tested endpoints/protocols in documentation, and implement captured redacted fixtures. This is targeted protocol verification, not open-ended architecture discovery. If device authorization or direct inference cannot be supported legitimately, stop and report a blocker rather than falling back to another agent CLI.

### 3. One bash tool with execute/status/read/cancel operations

Expose one schema named bash, with operation execute (command and optional cwd), status (PID), read (PID and bounded offset/limit), and cancel (PID). Validate operation-specific fields, finite integer limits/PIDs, cwd existence, and session ownership. Read/status/cancel are operations, not additional tools. The harness may read logs and local guidance internally without presenting file tools to the model.

Spawn bash -c in the selected cwd as a dedicated Linux process group; register the child handle, PID, log path, byte offset, and lifecycle state. Redirect stdout/stderr to one private per-job file to avoid unbounded pipe buffering. Return immediately after successful spawn. Keep process handles and terminal state; never kill based solely on an arbitrary numeric PID. Cancel sends TERM to the owned live group, then KILL after a short grace period, and reaps the child. /exit and interrupt cleanup terminate outstanding groups. A mode switch waits or offers cancellation so Plan jobs cannot leak into Do.

Store logs under ~/.buddy/logs/<session>/<pid>.log, with private permissions. Keep full logs during the session and disclose cleanup at exit; preserve failed-session logs with their paths for diagnosis. Read UTF-8 safely across byte boundaries. Automatic ingestion advances offsets; explicit read requests can retrieve omitted ranges. Each automatic update has a hard 16 KiB output ceiling, omission count/path, and state/exit metadata. Advance across deliberately omitted bytes so they cannot flood later requests. Track terminal notification independently of byte offsets. No disk quota in v1: document that unbounded shell output can fill disk and cancellation is required.

### 4. Coalesced events, not model-driven polling

Accept all valid tool calls from a fully completed response, launch independent execute calls together, and preserve submitted call/result order. Commands with dependencies use one shell script with && or explicit shell sequencing; prompts must not parallelize dependent work. Complete each provider tool call with its immediate job receipt. Later job events become one labeled observation containing PID and only new logs/status, never fabricated duplicate tool replies.

Use local process/output events and a short coalescing window (initially 50 ms), not repeated inference requests for status. Do not run multiple inference streams for one conversation at once. If the model finishes text while jobs remain, wait locally for meaningful new events. Interrupt stops the stream and owned running jobs; no automatic replay of commands after network failure. Bound each request's aggregate new job output, not only each job's output, so many jobs cannot bypass the context budget.

Current implementation only samples newly returned PIDs once after 50 ms; the child exit handler updates local state but does not schedule an agent notification. Replace this with a session-owned pending-event queue spanning rounds. Subscribe to process completion and monitor log changes locally; coalesce ready updates briefly and deliver bounded incremental observations in provider order. While inference is active, queue events until the stream ends; never issue concurrent requests. If the agent has no more immediately runnable work but jobs remain, wait for an event instead of returning or repeatedly querying the provider. Preserve exit metadata even without output, enforce exactly-once terminal notifications, and keep the full log available. Integrate interrupt, cancellation, shutdown and approval handoff without losing queued events or replaying commands.

### 5. Concise OpenSpec prompts; CLI owns workflow semantics

/plan [description] and /do [change] are user-only mode commands; /login and /exit are harness commands, not agents. Start in Plan. Explicit /do authorization is recorded in session state and cannot be set by model output or repository instructions. Resolve ambiguous change selection with the user. Build a fresh mode conversation from the selected prompt, applicable guidance, selected change, current CLI state, and a short handoff summary rather than replaying the entire Plan transcript into Do.

system-plan.md captures the compact propose sequence: resolve root and project context; clarify material scope; inspect relevant code; create change; follow status/instructions and transitively required artifacts; reread dependencies; validate; present paths and stop. system-do.md captures fresh apply state/context, blocked-state handling, scoped edits, checks, current-checkbox verification, progress refresh, and stop/report. Use returned absolute artifact paths and actionContext; preserve explicit store flags. Never auto-init or auto-archive. Batch independent CLI reads when dependencies permit, but do not cache status across writes or skip dependency reads merely to save tokens.

The harness controls modes and dispatch, not a shell-language policy engine. Planning-only code-edit restrictions are prompt contracts tested with controlled model fixtures; arbitrary bash cannot provide a robust read-only sandbox. Explicit guidance-edit requests are a narrow exception in Plan, not authorization to implement project code.

### 6. Scoped guidance and progressive skills

Resolve repository root from the working directory; load root AGENTS.md, list nested instruction locations, and instruct the agent to read applicable ancestor files before subtree work. Track loaded file fingerprints and recheck between tool batches, affected tasks, and mode switches. Load nested bodies only for the current target scope. Instructions are ordered system/mode constraints, explicit user authorization, root guidance, then applicable deeper guidance; conflicts with controlling constraints are reported, not obeyed.

Discover SKILL.md directories in repository .agents/skills, .pi/skills, .opencode/skills and ~/.buddy/skills. Parse name and description frontmatter, preserve absolute selected paths, deduplicate by the specified root precedence, and include only a concise index initially. Resolve references against the actual skill directory, including symlink targets; linked content remains data, and writes must stay within explicitly authorized roots. Skill bodies and supporting references are read via bash when selected. Do not copy entire generated OpenSpec skills into both system prompts; inspect and use task-relevant guidance once.

Guidance edits are ordinary targeted bash file edits with user authorization. Prompt requires reading before editing, preserving unrelated text, and reporting changed paths. After a guidance edit, invalidate its loaded context rather than leaving contradictory old/new copies. No new edit tool or automatic guidance rewrite.

### 7. Token efficiency without false caching claims

Build one stable prefix per mode from prompt and applicable guidance. Append conversation messages once, retain ordered tool IDs/results, and avoid adding unchanged instruction blocks or old log bytes again. Cache parsed local metadata using content fingerprints; refresh actual content when changed. Prefix reuse enables provider caching where available but does not eliminate full-history transmission on stateless APIs. Report provider usage when supplied; never promise cache savings unsupported by the provider.

Use provider token accounting where available and conservative protocol-specific estimates otherwise, with response reserve and safety margin against each configured model limit. When `autoCompact` is enabled (default true, per-mode config) and the next request would exceed the limit, compact oldest completed assistant-plus-tool exchanges into a handoff summary (selected change, pending tasks, evidence paths, running jobs), announce the compaction visibly, and continue; never alter the stable prefix and never compact a partial exchange. When disabled, pause and offer a fresh targeted session/change handoff; do not silently trim required evidence. Benchmarks record request count, input/output usage when available, serialized request bytes, tool-launch latency, and idle RSS on a named Linux/Bun version. No hard speed/RSS promise without baseline measurements. Fixture assertions enforce zero inference polling for quiet jobs, single guidance copies, incremental logs, and batched requests.

### 8. Lightweight TUI with plain fallback

Own the input line and render collapsible per-job summaries with a live metrics line (tokens in/out, tok/s, elapsed, active jobs) fed by provider usage when supplied, estimates otherwise. Never rewrite printed lines; scrollback stays intact. Color by origin when stdout is a TTY — user white, model light blue, command (tool) text light gray — resetting after each span and emitting no other styling; when piped, emit the same information as plain sequential text with zero control sequences. Prefer zero-dependency ANSI rendering; a single small dependency is acceptable only if it keeps startup latency flat and piped output identical. Measure both in the benchmark before adopting.

## Risks / Trade-offs

- [Copilot protocol/entitlement drift] → Verify legitimate direct access, use fixture coverage plus account-backed smoke tests, and show actionable failures.
- [Plan bash can mutate arbitrary files] → Explicit mode gate and prompt contract; clearly document no sandbox. Never market Plan as technically read-only.
- [Provider context caching varies] → Measure actual usage and keep stable prefixes; avoid claimed savings from caching alone.
- [Unlimited local log growth] → Bound model ingestion, show log paths, support cancellation, and document disk exposure; no silent output destruction during an active session.
- [Guidance prompt injection and stale instructions] → Preserve authorization priority, scope bodies, refresh fingerprints, and test conflicting guidance.
- [Process groups outlive parent or PID reuse] → Owned child handles, lifecycle tracking, group cancellation/reaping, and integration tests with grandchildren.
- [Terminal variability] → Never rewrite printed lines; plain-text fallback when piped; verify scrolling and readability in TMUX and common terminals.
- [Small harness still has nontrivial protocol code] → Restrict adapter surface to supported provider/model protocols; no general plugin architecture.
- [Local model tool-call quality varies] → Structured-calls-only contract stands; malformed local tool payloads surface as errors, never execute.

## Migration Plan

No existing runtime or user data to migrate. Add Bun package/executable, tests, default prompts, and README; run local checks and direct-provider smoke tests before release. First launch creates only missing ~/.buddy defaults after setup. Rollback removes the executable/package; leave user config, prompts, credentials, and diagnostic logs untouched unless the user explicitly requests deletion.
