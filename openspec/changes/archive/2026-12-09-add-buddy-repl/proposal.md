# Proposal

## Why

Coding-agent harnesses often add tool surfaces, context repetition, and workflow overhead that obscure the actual work. Buddy will be a self-contained, Linux-only REPL that keeps OpenSpec planning and implementation targeted while minimizing dependencies, latency, and repeated tokens.

## What Changes

- Create a TypeScript/Bun terminal REPL with exactly two agent modes: Plan and Do, independently configured provider/model selections, and streaming responses.
- Support direct GitHub Copilot authentication and API access plus OpenCode Zen/Go hosted API credentials and inference, without invoking another coding-agent CLI.
- Support a local provider: Unsloth endpoint (default `http://localhost:8888`), API key via `UNSLOTH_API_KEY`, model `unsloth/Qwen4-35B-A3B-GGUF`; configured per mode like hosted providers, assuming an OpenAI-compatible `/v1/chat/completions` path.
- compact context automatically when enabled (`autoCompact`, default true, per mode): before a request that would exceed the model limit, Buddy visibly compacts oldest completed history into a handoff summary and continues, preserving tool-call pairing and unresolved tasks.
- Expose exactly one model tool, `bash`: execute asynchronously, track jobs by PID, redirect output to private logs, and feed bounded incremental results back through the harness.
- Track running jobs across model rounds and notify the agent of coalesced output and terminal state when available; quiet jobs wait locally without repeated provider polling.
- Implement concise OpenSpec propose/apply workflows: preserve CLI schema, roots, instructions, dependencies, and blocked states; require explicit Plan-to-Do authorization.
- Store config, credentials, and editable `system-plan.md` / `system-do.md` under `~/.buddy/`.
- Discover applicable repository `AGENTS.md` and Agent Skills metadata, load relevant skill bodies on demand, and support explicit edits to repository guidance and skills using bash. Support the standard SKILL.md directory format used by `npx skills`; no skill marketplace or installer integration.
- Batch independent commands and tool calls, retain stable request prefixes, and avoid replaying unchanged logs or unnecessarily loading unrelated context.
- Present the session through a lightweight, fast TUI (owns input; collapsible tool outputs, live metrics, scrolling) with a plain-text fallback when piped. Interactive color scheme: user text white, model text light blue, command (tool) text light gray; no ANSI when piped.

## Capabilities

### New Capabilities

- `provider-sessions`: Direct provider authentication (hosted and local), per-mode model configuration, streaming inference, and credential protection.
- `bash-jobs`: Single-tool asynchronous command execution, PID lifecycle, log ingestion, cancellation, and bounded output.
- `openspec-workflow`: Interactive Plan/Do modes with targeted, CLI-driven OpenSpec propose/apply semantics and explicit handoff.
- `repository-guidance`: Scoped AGENTS.md and Agent Skills discovery, selective loading, explicit editing, and context refresh.
- `repl-display`: Lightweight TUI session display with collapsible tool outputs, live metrics, scrolling, a three-color scheme (user white, model light blue, command light gray), plus a plain-text fallback.

### Modified Capabilities

None. Existing spec inventory is empty.

## Impact

Greenfield repository: only generated OpenSpec integrations exist today; no application, tests, package manifest, or existing behavior is being replaced. New implementation will add a Bun executable, small source modules, unit/integration tests, default prompts, and usage documentation. Runtime dependencies are Linux, Bun, bash, and the OpenSpec CLI; hosted provider access requires valid accounts/entitlements and network access, while the local Unsloth provider needs only a reachable endpoint. No other coding-agent CLI, multi-agent scheduler, cross-platform support, automatic archive, plugin system, or persistent session resume is included. The TUI stays lightweight and fast; no full-screen framework that harms startup latency or piped output. Arbitrary bash runs with the user's permissions; Plan restrictions are workflow contracts, not a security sandbox.
