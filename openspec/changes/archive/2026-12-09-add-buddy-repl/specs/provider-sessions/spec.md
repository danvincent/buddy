# Spec Delta

## Purpose

Let Buddy authenticate directly with supported hosted and local providers and use independently configured models for planning and implementation.

## ADDED Requirements

### Requirement: Direct hosted provider authentication
Buddy SHALL handle GitHub Copilot device authorization and OpenCode Zen/Go API-key entry directly, without requiring or invoking another coding-agent CLI. It MUST report authentication, entitlement, and unsupported-model failures without silently substituting a provider or model.

#### Scenario: Copilot login
- **WHEN** the user selects Copilot login without stored credentials
- **THEN** Buddy displays the device authorization instructions, respects polling intervals and expiry, and stores credentials only after successful authorization

#### Scenario: Hosted API key
- **WHEN** the user submits an OpenCode Zen or Go key through Buddy's login interface
- **THEN** Buddy stores it privately and uses the selected hosted service directly

#### Scenario: Key from environment
- **WHEN** OPENCODE_API_KEY is set in the environment
- **THEN** Buddy uses it for both OpenCode Zen and Go without requiring stored file credentials

#### Scenario: Expired or denied access
- **WHEN** authorization expires, is denied, or the configured model is unavailable
- **THEN** Buddy reports an actionable error and neither changes the selected model nor executes new model-originated commands

### Requirement: Local Unsloth endpoint
Buddy SHALL support a local provider with a configurable base URL (default `http://localhost:8888`), model (`unsloth/Qwen4-35B-A3B-GGUF`), and API key from `UNSLOTH_API_KEY` (stored credential as fallback), assuming an OpenAI-compatible `/v1/chat/completions` path. It MUST fail visibly on unreachable endpoints or missing keys, and MUST NOT send hosted auth or Go session headers to the local endpoint.

#### Scenario: Keyed local chat with tools
- **WHEN** UNSLOTH_API_KEY is set and the endpoint serves model unsloth/Qwen4-35B-A3B-GGUF
- **THEN** Buddy streams text and structured tool calls through the same bash tool contract as hosted providers

#### Scenario: Unreachable endpoint or missing key
- **WHEN** the endpoint refuses connections or no key is configured
- **THEN** Buddy reports an actionable connection or configuration error before inference
### Requirement: Private local configuration and prompts
Buddy SHALL keep config, credentials, system-plan.md, and system-do.md under ~/.buddy/. Config MUST select a provider and model for each mode. Initialization MUST preserve existing files; invalid config or unreadable prompts MUST fail visibly before inference. Secrets MUST NOT appear in model context, normal diagnostics, or authentication logs.

#### Scenario: First start and subsequent start
- **WHEN** Buddy initializes its home directory and later starts again
- **THEN** it creates missing defaults with private permissions and preserves user-edited config and prompts

#### Scenario: Different mode models
- **WHEN** Plan and Do have different configured provider/model pairs
- **THEN** each mode uses its own pair and corresponding system prompt

#### Scenario: Invalid config
- **WHEN** a required model selection is missing or config is malformed
- **THEN** Buddy names the configuration error before making an inference request

### Requirement: Streaming and failure-safe inference
Buddy SHALL stream text and assemble complete tool calls before dispatch. Failed or interrupted requests MUST leave the REPL usable and MUST NOT automatically replay already dispatched commands. Partial tool arguments MUST never execute.

#### Scenario: Split tool arguments
- **WHEN** a tool call arrives in multiple stream chunks
- **THEN** Buddy executes it only after complete valid arguments and a completed tool-call response

#### Scenario: Interrupted stream
- **WHEN** a connection drops or the user interrupts inference
- **THEN** Buddy reports interruption, executes no incomplete calls, and accepts the next REPL command
