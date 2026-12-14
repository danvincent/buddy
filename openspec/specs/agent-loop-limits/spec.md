# agent-loop-limits Specification

## Purpose

Configurable safety limits on Buddy's agentic inference/tool loop, giving users control over the maximum number of tool rounds a single turn may take while preserving a predictable, visible stop behavior.

## Requirements

### Requirement: Configurable maximum agent turns

Buddy SHALL accept an optional top-level `maxAgentTurns` integer in `~/.buddy/config.json` that sets the maximum number of inference/tool rounds in one user turn. The value MUST be a positive integer. When absent, Buddy SHALL default to 100, preserving existing behavior. Non-integer, non-positive values SHALL be rejected during config validation before any inference request is made, with a visible error naming `maxAgentTurns`.

#### Scenario: Default when setting is absent

- **GIVEN** a config with no `maxAgentTurns` field
- **WHEN** a user turn runs
- **THEN** the loop stops at 100 tool rounds as before

#### Scenario: Explicit maximum is honored

- **GIVEN** a config with `"maxAgentTurns": 250`
- **WHEN** a user turn reaches its 250th tool round
- **THEN** Buddy stops that turn at that round instead of an earlier cap

#### Scenario: Invalid value is rejected

- **GIVEN** a config with `"maxAgentTurns": 0` or `"maxAgentTurns": "many"` or `"maxAgentTurns": 10.5`
- **WHEN** the config is loaded
- **THEN** startup fails before inference with a visible error naming `maxAgentTurns` and the positive-integer requirement

### Requirement: Visible stop at the configured limit

When a turn reaches the configured maximum number of tool rounds, Buddy SHALL stop the loop, emit a bounded harness notice on screen stating the limit reached and that the user should re-ask to continue, and end the turn without further inference or tool calls. The notice MUST reflect the configured value (not a hardcoded number).

#### Scenario: Stop notice uses configured value

- **GIVEN** `"maxAgentTurns": 5` and a turn that keeps issuing tool calls
- **WHEN** the fifth tool round completes
- **THEN** Buddy emits a notice containing `5`, stops dispatching further tool calls, and returns control to the prompt

#### Scenario: Successful answer before the limit is unaffected

- **GIVEN** any configured `maxAgentTurns` value
- **WHEN** the model answers without further tool calls before reaching that round
- **THEN** the turn completes normally with no stop notice

### Requirement: Stalled-round backstop unchanged

The separate stalled-round backstop SHALL remain at 3 identical tool-call rounds with no new output and MUST NOT be affected by `maxAgentTurns`. If both limits would trigger on the same round, the stalled-round backstop SHALL take precedence.

#### Scenario: Stalled rounds stop before a high configured limit

- **GIVEN** `"maxAgentTurns": 500` and three consecutive identical tool-call rounds producing no new output
- **WHEN** the third stalled round completes
- **THEN** Buddy emits the existing stalled-round notice and stops, without reaching 500 rounds
