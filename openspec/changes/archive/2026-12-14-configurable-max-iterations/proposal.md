# Proposal

## Why

The agentic turn loop in `src/repl.ts` stops after a hardcoded `MAX_AGENT_TURNS = 100` tool rounds, with no way to raise or lower that safety backstop without editing source and reinstalling. Users doing long multi-step work hit the cap unexpectedly, while the number is undocumented as a setting. Making it a validated config value with a default of 100 keeps today's behavior for existing configs while letting users tune it.

## What Changes

- Add an optional top-level `maxAgentTurns` setting to `~/.buddy/config.json`, default `100`, validated as a positive integer before inference.
- Replace the hardcoded `MAX_AGENT_TURNS` constant in the REPL loop with the resolved config value, keeping the same stop notice and "re-ask to continue" behavior.
- Keep the separate stalled-round backstop (`MAX_STALLED_ROUNDS = 3`) unchanged and out of scope.
- Update README config docs and tests to cover the default, explicit values, and invalid-value rejection.

## Capabilities

### New Capabilities
- `agent-loop-limits`: Configurable safety limits on the agentic inference/tool loop, owning the max-iterations backstop, its default, validation, and the visible stop behavior.

### Modified Capabilities
<!-- No existing capability owns the iteration backstop; this introduces one. -->

## Impact

- `src/config.ts` (config interface, default, validation), `src/repl.ts` (loop limit and notice), `README.md` (config schema and agentic-loop description), and config tests.
- No change to provider APIs, the `bash`/`switch` tools, status reporting, or prompt rendering. Backward compatible: absent setting resolves to 100.
