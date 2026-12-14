# Provider protocols (verified 2026-12-07; live account tests pending)

Buddy speaks directly to hosted APIs. No coding-agent CLI is invoked. Endpoints below are defaults, overridable per call (`zenBase`/`goBase`).

## GitHub Copilot

- Device flow: `POST https://github.com/login/device/code` `{client_id: Iv1.b507a08c87ecfe98, scope: read:user}` → `{device_code, user_code, verification_uri, expires_in, interval}`. Poll `POST https://github.com/login/oauth/access_token` with `grant_type urn:ietf:params:oauth:grant-type:device_code`. Handles `authorization_pending`, `slow_down` (+5s), `access_denied`, `expired_token`.
- Inference: `POST https://api.githubcopilot.com/chat/completions` (OpenAI-compatible `messages/tools/stream`), `Authorization: Bearer <token>`. Token refresh/entitlement endpoints follow the current Copilot API; fixture tests cover the device states above.
- Account needed: GitHub account with Copilot entitlement and a tool-capable model. Failures (401/403/404/422/429) surface as auth/model/rate errors; model never substituted silently.
- Live verification: **blocked — no Copilot credentials in this environment**. Fixtures in `tests/providers.test.ts` are redacted and offline.

## OpenCode Zen / Go

- Defaults (verified against installed `@opencode/cli` binary, 2026-12-07): Zen `https://opencode.ai/inference/openai/v1`, Go `https://opencode.ai/inference/go/openai/v1`, path `/chat/completions`, header `Authorization: Bearer <key>`, OpenAI-compatible body `{model, messages, tools, stream:true}`. Alternates exist per provider (`/anthropic/v1`, `/google/v1beta`, ...); Buddy uses the OpenAI-compatible hosts.
- Login: `$OPENCODE_API_KEY` (used for both Zen and Go) or masked `/login zen|go`; file keys stored 0600, atomic rename; never exported to job env or model context; diagnostics redacted.
- Live verification (2026-12-07, `scripts/smoke-opencode.ts`, key from env, redacted): Zen `/models` 200 (59 models) — chat on free model 429 `FreeUsageLimitError`, paid model 402 (billed from balance); Go `/models` 200 (36 models) — chat on `glm-5.3-flash` 200 streaming, 4 SSE frames + `[DONE]`, with bash tool schema offered and accepted. Go requires `x-opencode-session: <uuid>` per request (Buddy generates one). Copilot live login untested — no credentials in this environment.

## Local Unsloth

- Endpoint: configurable `baseUrl`, default `http://localhost:8888/v1`, path `/chat/completions`, header `Authorization: Bearer <key>` from `$UNSLOTH_API_KEY` (stored `unsloth.apiKey` fallback). No session headers, no login flow.
- Live verification (2026-12-07/08): `GET /v1/models` with Bearer key → 200, OpenAI shape; loaded model `unsloth/Qwen4-35B-A3B-GGUF` (context 32768). Unauthenticated → `authentication_error`. Empty-model 400 correctly surfaces as actionable error (`request rejected (400) ... No model loaded. Call POST /inference/load first...`); model loaded via `POST /v1/load {"model_path": ...}` → 200. Chat path verified live through buddy's own stack: structured `bash` call (`operation=status pid=1`) returned, parsed, and dispatched — no inference beyond one minimal tool-call probe.
- Model choice: use the full id from `/v1/models`. Tool-capable model required — Buddy only dispatches structured `tool_calls`; text-format tool output surfaces as an error, never executes. Small local models observed emitting tools as text (Ollama `qwen2.5-coder:7b`); prefer larger instruction-tuned models.

## Streaming

SSE `data:` frames, `[DONE]` skipped, split-chunk safe. Text accumulates; `tool_calls[index]` deltas merge `id/name/arguments` until the final message completes; only complete valid-JSON calls dispatch. Partial/invalid args never execute. Abort leaves REPL usable; dispatched commands never auto-replay.

## Security limits

Arbitrary `bash` runs with user permissions; Plan-only restriction is a prompt contract, not a sandbox. Stored credentials are readable by user-owned processes. Retry: no automatic replay after network/401/429; user re-issues.

## Agent status protocol (OSC 7501 + OSC 0)

Buddy publishes its REPL lifecycle state to terminal observers such as herdr, and mirrors the latest record into a private status file. This section documents the exact wire format asserted by `tests/status.test.ts` (ESC = `\x1b`, BEL = `\x07`).

### Terminal sequences

- **OSC 7501 (state):** `ESC ] 7501 ; state=<word>:app=buddy BEL`, where `<word>` is exactly one of `idle`, `working`, `blocked`, `error`, `done`. `blocked` records append `:kind=<kind>:msg=<msg>`; `<kind>` is `question` (a plan-mode turn presented artifacts) or `auth` (a pending `switch` approval or a blocked `/apply` handoff). `<msg>` is a fixed, bounded string (e.g. `plan ready — awaiting your direction`, `awaiting approval to switch to apply`, `handoff blocked — no implementation started`); `msg` is capped at 240 chars and never contains prompt text, model output, or secrets. The approval-waiting message is reserved for the `switch` tool: `/apply` is already an explicit authorization, so a blocked apply reports the blocker, never "awaiting authorization".
- **OSC 0 (title):** `ESC ] 0 ; buddy (<mode>)[ change=<name>] BEL`, where `<mode>` is `plan` or `do` and ` change=<name>` is present only when a change is selected. The title is capped at 120 chars and emitted only when the mode or selected change changes.

Examples (the exact bytes asserted in tests):

```
\x1b]7501;state=idle:app=buddy\x07
\x1b]7501;state=working:app=buddy\x07
\x1b]7501;state=blocked:app=buddy:kind=question:msg=plan ready — awaiting your direction\x07
\x1b]7501;state=blocked:app=buddy:kind=auth:msg=awaiting approval to switch to apply\x07
\x1b]7501;state=blocked:app=buddy:kind=auth:msg=handoff blocked — no implementation started\x07
\x1b]7501;state=error:app=buddy\x07
\x1b]7501;state=done:app=buddy\x07
\x1b]0;buddy (plan)\x07
\x1b]0;buddy (do) change=add-auth\x07
```

Consecutive identical state records (same state, kind, msg) are deduplicated; a multi-iteration turn emits a single `working` record. `error` is latched until the next user command or turn begins; `done` is emitted only at shutdown (`/exit`, SIGINT). Terminal emission is gated at the injection point in `src/main.ts`: bytes are written only when stdout is a TTY **and** `status.report` is enabled, so piped output and log files contain no OSC sequences.

### Status file

Buddy mirrors the last published record into `<BUDDY_HOME>/status.json` (default `~/.buddy/status.json`, mode 0600), written atomically via temp-file + rename so readers never observe a partial document. Shape:

```json
{
  "state": "working",
  "ts": "2026-12-08T07:59:15.976Z",
  "mode": "do",
  "change": "add-auth",
  "pids": [1234, 5678],
  "kind": "question",
  "msg": "plan ready — awaiting your direction"
}
```

- `state` — one of the five enum words above; `ts` — ISO-8601 timestamp.
- `mode` — `plan`|`do`; `change` — selected change name or `null`; `pids` — live job PIDs.
- `kind`/`msg` — present only on `blocked` (and `error` may carry a generic `msg`).

All fields are built from fixed vocabulary plus safe metadata (mode, change name, error kind); credentials, prompts, model/job output, and work file paths never enter the record.

### Configuration

Top-level `status.report` in `~/.buddy/config.json` (default `true`, non-boolean values rejected) disables both terminal sequences and status-file writes when set to `false`. REPL behavior and job execution are unchanged. Tests inject an in-memory sink (`StatusReporter` writes unconditionally to its sink) to assert the exact record sequence without a TTY.
