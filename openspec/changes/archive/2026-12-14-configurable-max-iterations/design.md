# Design

## Context

`src/repl.ts` defines `MAX_AGENT_TURNS = 100` as the per-turn backstop in `Repl.turn`'s agentic loop; `MAX_STALLED_ROUNDS = 3` is a separate, independent guard. Config is loaded and validated in `src/config.ts` (`BuddyConfig`, `validateConfig`, `DEFAULT_CONFIG`), and existing optional values (e.g. `autoCompact`, `status.report`) demonstrate the pattern: absent fields load for legacy configs, invalid values fail validation before inference. The README documents config options and the agentic loop. See proposal.md - Why for motivation.

## Goals / Non-Goals

**Goals:**
- Resolve the loop limit once from config, at turn start, defaulting to 100.
- Keep the stop notice visible and parameterized by the resolved value; preserve all other loop behavior.

**Non-Goals:**
- Making `MAX_STALLED_ROUNDS` (3) configurable, or changing stalled detection.
- Per-agent or per-mode iteration limits (single global setting only).
- Altering provider calls, tools, status reporting, or the prompt.

## Decisions

**Single top-level `maxAgentTurns` integer, default 100.** A global scalar matches the scope of the existing hardcoded constant and avoids the ambiguity of per-mode limits. Validation requires a positive integer; a non-integer or value < 1 is rejected at `loadConfig` with an error naming the field. Alternative: per-agent overrides under `agents` — rejected as unnecessary scope (users asked only to make the cap configurable). Alternative: an env var — rejected because Buddy's other tunables live in `config.json` and validation must be uniform.

**Resolve in `Repl.turn`, not at module load.** The loop reads the configured value at the start of each turn (`const maxTurns = this.o.config.maxAgentTurns ?? DEFAULT_MAX_AGENT_TURNS`), keeping `ReplOpts` unchanged and allowing tests to pass a config directly. The exported default constant stays as the fallback so external compatibility (tests importing `MAX_AGENT_TURNS`) is preserved by re-exporting it or replacing uses with the resolved value. Alternative: storing a resolved field on `Repl` — rejected because config is immutable per session and reading it per turn is simpler.

**Stop notice includes the configured number.** The existing notice format ("stopped after N tool rounds; re-ask to continue") is retained with `N` substituted from the resolved value. The stalled-round check runs first, so if both trigger on the same round the stalled notice wins.

## Risks / Trade-offs

- Very large values can produce long, expensive turns → Mitigation: accept only positive integers and document that the value is a safety backstop, not a target; stalled-round guard remains at 3.
- Legacy configs lack the field → Mitigation: default 100 keeps behavior byte-identical; no migration needed.
- Tests that import `MAX_AGENT_TURNS` → Mitigation: keep the constant exported as the default (renamed semantically but same value) and update tests to assert config-driven values.

## Migration Plan

No file or config migration: absent `maxAgentTurns` resolves to 100. Update README and tests alongside the code. Rollback is reverting the config field and restoring the constant reference.

## Open Questions

None.
