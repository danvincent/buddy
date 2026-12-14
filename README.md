# Buddy

Self-contained Linux REPL coding agent with four OpenSpec-oriented agents (Explore, Propose, Update, Apply), two model-visible tools (`bash` and a minimal `switch`), and direct hosted inference. No other coding-agent CLI is invoked.

## Prerequisites

- Linux, [Bun](https://bun.sh) >= 1.1, `bash`, [OpenSpec CLI](https://github.com/Fission-AI/OpenSpec) (`openspec`)
- Accounts/entitlements: GitHub Copilot (device flow) and/or OpenCode Zen / OpenCode Go API keys; network access

## Setup
```sh
./install.sh   # bun install + link ~/.local/bin/buddy
buddy [dir]    # start REPL against dir (default: cwd)
```

First start creates `~/.buddy/` (0700): `config.json`, `auth.json` (0600), the shared `system.md` (0600), built-in agent prompts in `agents/{explore,propose,update,apply}.md` (0600), optional user guidance `agents/<id>.local.md`, legacy `system-plan.md`/`system-do.md` for rollback, plus `logs/` and `skills/`. Set `BUDDY_HOME` to relocate (tests use temp dirs).

The shared and built-in agent prompts are **Buddy-owned generated assets**: every start/rebuild regenerates them atomically from canonical definitions with 0600 permissions, so stale, edited or deleted files self-heal and an upgraded install cannot keep legacy "You are Plan"/"You are Do" identities. To hand-own a specific built-in prompt, add `"userOwnedPrompts": ["<id>", ...]` to `config.json`; Buddy then preserves that file and prints a notice at startup. Legacy `system-plan.md`/`system-do.md` are never rewritten and are not used for active prompts; a failed regeneration or read is reported instead of falling back to them.

Genuine user customization lives in `agents/<id>.local.md`, which is **never overwritten** and is appended beneath the controlling built-in rules in requests. On first upgrade after this change, only legacy lines that differ from the shipped stock Plan/Do templates are seeded into those local guidance files, once; the legacy files stay untouched. If guidance conflicts with the authorization boundary, the controlling rules win and Buddy reports a harness notice.

## Config schema (`~/.buddy/config.json`)

```json
{ "plan": { "provider": "copilot", "model": "gpt-4.1", "maxContextTokens": 128000 },
  "do": { "provider": "opencode-zen", "model": "zen-1", "maxContextTokens": 128000 },
  "status": { "report": true },
  "prompt": { "style": "plain" },
  "maxAgentTurns": 100 }
```

`provider` is `copilot`|`opencode-zen`|`opencode-go`|`local`. Each mode has its own provider/model/limit plus optional `baseUrl` (local default `http://localhost:8888/v1`) and `autoCompact` (default true). Local example: `{ "provider": "local", "model": "unsloth/Qwen4-35B-A3B-GGUF", "maxContextTokens": 32768 }`. Optional top-level `"status": { "report": false }` disables agent status reporting (default `true`; non-boolean values rejected). Invalid config fails before inference. Built-in prompts reload on agent switch from their canonical files; put your own guidance in `agents/<id>.local.md` (or opt out per agent with `userOwnedPrompts`).

Optional top-level `"display": { "mode": "default"|"minimal" }` controls screen output; see [Minimal display](#minimal-display). Omitted or `default` preserves today's output. Other values (including non-strings) fail config validation before inference with an error naming `display.mode` and both valid values.

Optional top-level `"maxAgentTurns"` (default `100`) sets the maximum inference/tool rounds in a single turn; it must be a positive integer (invalid values, including `0`, negatives and non-integers, fail config validation before inference with an error naming `maxAgentTurns`). On reaching the limit Buddy stops visibly with a notice naming the configured number and asks you to re-ask to continue; this is a safety backstop, not a target. Stalled-round detection (identical calls with no new output, 3 rounds) is separate and unchanged, and takes precedence if both would trigger on the same round.

**Agent → model mapping:** existing `plan` settings serve Explore, Propose and Update; existing `do` settings serve Apply. Optional per-agent overrides under `"agents"` take precedence without rewriting legacy config, e.g. `{ "agents": { "explore": { "provider": "copilot", "model": "gpt-4.1-mini", "maxContextTokens": 128000 } } }`.

## Minimal display (`display.mode`)

Set `"display": { "mode": "minimal" }` in `~/.buddy/config.json` for a chronological, low-noise screen:

```json
{ "display": { "mode": "minimal" } }
```

Valid values are `default` (the fallback when the flag is absent — unchanged output) and `minimal`. Invalid or non-string values fail config validation before inference.

In minimal mode the on-screen turn contains only:

- One timestamped line per tool call: `[<ISO-8601 UTC>] <label> [detail]`. Bash calls are labeled `bash read` (`status`/`read`/`cancel`), `bash edit` (write-like `execute`), or `bash run` (other `execute`), with `pid=<n>` when a launched job reports one. `switch` calls are labeled `switch`. Classification is a **best-effort string heuristic** (redirection, `tee`, `sed -i`, `rm`/`mv`/`cp`/`mkdir`/`touch`/`chmod`, heredocs, …) and never runs the command; use `bash read`/logs for the full command and output.
- One timestamped token line per round: `[<ts>] tokens ↑<in> ↓<out>`, with `(est)` appended when usage is estimated rather than provider-reported. The verbose metrics line (tok/s, elapsed, job count) is not shown.

Timestamped lines (and critical notices) are emitted as blocks with exactly one blank line between them. Streamed model prose ("thinking") is **hidden on screen** but the complete assistant text stays in model history and the turn result; markdown styling is not applied to hidden prose. Job output stays in logs and history with no excerpt, omission footer, or log path on screen. Critical notices remain visible: harness stop/compaction notices, errors, and the switch-approval prompt. The input prompt, agent status reporting (OSC sequences and `status.json`), model-visible tools, system/agent prompts, and authorization boundaries are unchanged. On a non-TTY (piped) stream minimal output uses the same content rules in plain text with no ANSI sequences; with color enabled on a TTY, minimal lines use the same command-gray coloring as other display lines.


## Prompt style (`prompt.style`)

The REPL prompt is configurable via an optional top-level `prompt` object. It defaults to `plain`, which keeps the original bytes `buddy(<mode>)> ` and requires no config edits. Valid styles are `plain`, `minimal`, `powerline`, and `nerd`; invalid or non-string values fail before inference with an error naming the valid values.

```json
{ "prompt": { "style": "powerline" } }
```

- `plain` — original plain prompt (default).
- `minimal` / `powerline` — colored, single-line blocks in this order: active agent label, selected change (when set), active provider/model, working directory (`~` for home), and active jobs (when > 0), ending in `❯ `. The label names the active agent — `EXPLORE`, `PROPOSE`, `UPDATE`, or `APPLY` (the startup default is Propose, so it reads `PROPOSE`) — and follows agent switches; it never shows a legacy `PLAN`/`DO` compatibility label. No font dependency.
- `nerd` — same blocks with Nerd Font private-use-area glyphs. Install a Nerd Font such as **Cascadia Code Nerd Font** (or Cascadia Mono / JetBrains Mono / Fira Code Nerd variants) and select it in your terminal. Without a Nerd Font, glyphs render as tofu boxes — use `minimal`, `powerline`, or `plain` instead. No font is downloaded or detected at startup.

The provider/model block reads `<provider>:<model>` for the agent's resolved config, e.g. `copilot:gpt-4.1`, and follows the same agent→model mapping and per-agent overrides described above. With a styled style selected, the default model mapping, and no selected change, a TTY prompt looks like:

```
PROPOSE copilot:gpt-4.1 ~/src/buddy ❯
```

(each block is ANSI-colored with a reset after every color span; colors omitted here for readability). The model block uses its own distinct color and appears only in styled TTY output.

ANSI colors and styled blocks are emitted only on an interactive TTY. Plain (`plain`) and piped/non-TTY output keep the original `buddy(<mode>)> ` bytes with the `plan`/`do` compatibility mode and no agent label or provider/model text — agent and model labeling apply only to styled TTY output. Piped output and logs are always byte-identical to the plain prompt, with no escape sequences or glyphs. Dynamic content is bounded (cwd ≤ 40 chars with `~`/leading ellipsis, change names and provider/model strings ≤ 24 chars) and derived only from safe metadata — never prompts, model output, job text, or secrets. The prompt is local UI and never enters model history.

## Login

- `/login copilot` — Buddy shows device code/URL, polls with `interval`/`slow_down`, respects expiry/denial; no CLI invoked.
- `/login zen|go` — or export `$OPENCODE_API_KEY` (env wins for both services); fallback is masked key entry stored privately in `auth.json` (atomic write). Keys never appear in model context, logs, or child env.
- Local Unsloth needs no login: export `$UNSLOTH_API_KEY` (or store under `unsloth.apiKey` in `auth.json`) and set the mode provider to `local`.

See `docs/protocols.md` for endpoints, tested models, and redaction rules.

## Agent status reporting

Buddy publishes its REPL lifecycle state to terminal observers (e.g. herdr) and a private status file. Reporting is on by default and can be disabled with top-level `status.report: false` in `~/.buddy/config.json`. Terminal sequences are written only when stdout is a TTY and reporting is enabled; piped output and logs stay free of escape sequences.

On an interactive TTY, Buddy emits these exact sequences (ESC = `\x1b`, BEL = `\x07`):

- State (OSC 7501): `ESC ] 7501 ; state=<word>:app=buddy BEL`, with `<word>` one of `idle`, `working`, `blocked`, `error`, `done`. A `blocked` record adds `:kind=question|auth` and a fixed `:msg=` (e.g. `plan ready — awaiting your direction`, `awaiting approval to switch to apply`, `handoff blocked — no implementation started`). The approval-waiting message is reserved for the `switch` tool; a blocked `/apply` reports the blocker instead. Identical consecutive records are deduplicated.
- Title (OSC 0): `ESC ] 0 ; buddy (<plan|do>)[ change=<name>] BEL`, emitted only when the mode or selected change changes.

The same state is mirrored into `~/.buddy/status.json` (0600, written atomically via temp-file + rename): `{ "state": ..., "ts": "<ISO-8601>", "mode": "plan"|"do", "change": <name|null>, "pids": [...], "kind"?: ..., "msg"?: ... }`. All fields are short, built from fixed vocabulary plus safe metadata; prompts, credentials, and job output never enter a status record. See `docs/protocols.md` for the full protocol details.

## REPL

Starts in **Propose**. Commands: `/explore`, `/propose`, `/update [change]`, `/apply <change>`. Legacy `/plan [change]` is an alias for Propose and `/do <change>` is an alias for Apply (both are a single explicit user authorization; model/repo text cannot authorize). `/apply <change>` is the explicit authorization: it switches to Apply and preloads the change's apply context immediately, and your next instruction starts implementation — no second approval is needed. A blocked handoff reports the blocker and starts no implementation. Also `/login ...`, `/exit`. Mode switch with live jobs refuses until jobs finish/cancel. Plan stops after presenting artifacts. Each mode switch injects the repo's OpenSpec change roster (progress, recency) into fresh context; `/do <change>` additionally preloads that change's task list, progress, and blocked state, so the first model turn after your next instruction can implement immediately (~1s of local CLI calls per switch). `/do` with no selection lists changes and asks which to apply. Each turn is an agentic loop: tool results and job output feed back to the model until it answers without new calls; identical calls with no new output stop after 3 stalled rounds (separate, unchanged), with a configurable `maxAgentTurns` backstop (default 100).

## OPSX agents

- **Explore** — investigate files and OpenSpec state, report findings; never edits code or writes planning artifacts without explicit confirmation; cannot call `switch`.
- **Propose** — create NEW OpenSpec planning artifacts only, following CLI instruction order; validate and stop. No implementation.
- **Update** — revise EXISTING planning artifacts only after explicit user confirmation; never edits code.
- **Apply** — implement only an explicitly authorized change: read every CLI-returned context file, work bounded tasks, verify and report.

All agents resolve the OpenSpec root/store via the CLI (append `--store <id>` from `openspec store list --json` when store-backed), honor `blocked` states, and stop visibly instead of guessing. The regenerated `~/.buddy/system.md` holds tool, safety and approval rules for every agent; `~/.buddy/agents/*.md` holds the focused workflow prompt for each, with optional `agents/<id>.local.md` appended beneath it. Switching replaces only the agent prompt while keeping one copy of the shared rules — no extra model call. The stable shared prefix may help provider caching where supported; no fixed savings are claimed.

## Switch proposal and approval

Propose and Update may call the minimal `switch` tool `{ "target": "apply", "change": "<name>" }` to *propose* a handoff. This is the only state that waits for approval: Buddy shows the target change, pauses the agent loop, and waits for an explicit `yes`. Running `/apply <change>` yourself is the alternative handoff — it is itself the authorization: it switches to Apply and preloads the change's context immediately, and your next instruction starts implementation — no second approval. Any other response (including `no`, cancellation, agent selection, EOF or interrupt) clears the proposal. After `yes`, Buddy re-resolves root/store, checks for active jobs, re-runs status and apply instructions, refuses blocked/missing/changed targets visibly, and only then starts Apply for the displayed change without a second instruction. `/apply` and `/do` are separate explicit user authorizations and use the same readiness gate. Status reporting shows `awaiting approval to switch to apply` and `handoff blocked — no implementation started` using fixed vocabulary and safe metadata only.

**Bash is unsandboxed:** it runs with the user's permissions. Agent boundaries are prompt/workflow constraints, not filesystem security isolation.

## Display

Every visible item is a discrete **block** separated by exactly one blank line — in both default and minimal modes, on TTY and when piped — including the prompt re-displayed after a turn. No cursor movement or alternate screen: output scrolls normally, and blank lines inside an assistant answer are preserved (only the seam between blocks is normalized).

The assistant answer is the **most prominent** block: on a TTY it uses the model color (light blue) with simple markdown styling — headings and list markers bold, `**bold**`, `*italic*`, inline code and fenced code blocks in command gray — using the existing color vocabulary. The answer is buffered until the provider finishes so markdown can be styled against the complete text; a transient in-place spinner (`⠋`) shows while it loads on a TTY. The spinner only rewrites its own current line and is fully erased before the answer block; piped output has no spinner bytes. Only six constructs are styled; other syntax passes through verbatim. Model text is inert: ESC/ANSI sequences are stripped, nothing is executed or fetched, and rendering is size-capped. Stored history and turn results keep the exact original text.

Supporting output stays visible but subdued with command-gray styling: a compact job **roll-up** (`[bash execute pid=… state … · N lines, N bytes · log <path> · bash read <pid>]`), tool/token lines, a metrics line per round (tokens in/out, tok/s, elapsed, active jobs), compaction notices, harness notices and the switch-approval prompt. The roll-up never prints job body lines; full output remains in the private log, the model-visible `[jobs]` history observation and the turn result. Exit codes and terminal states stay in the roll-up.

Colors appear only on an interactive TTY (user white, model light blue, command gray, reset after each span); typed input keeps the terminal default. Piped/non-TTY output is plain text with identical words, counts, log paths and one-blank-line separators, and zero ANSI sequences. Prompt bytes, OSC 7501 / OSC 0 / `status.json` reporting, tools, prompts and authorization are unchanged. For timestamped tool/token-only output, see [Minimal display](#minimal-display).

## The one tool: `bash`

Schema: `{ operation: execute|status|read|cancel, command?, cwd?, pid?, offset?, limit? }`. Only `bash` is exposed in both modes; unknown tools error without spawning.

- `execute {command, cwd?}` → immediate `{pid, running, logPath}`; runs `bash -c` in its own process group.
- Output → private per-job log (`~/.buddy/logs/<session>/<pid>.log`, 0600). Auto-ingestion delivers new bytes only, max 16 KiB per job per turn (aggregate-capped), marks omissions with log path, reports terminal status exactly once. Full logs kept for the session; failed-session logs kept with path shown at exit.
- Buddy waits locally for new output or completion from all session-owned jobs, coalesces updates, and sends them to the model automatically. Quiet jobs do not cause repeated provider requests; output or exits during inference are queued until that request finishes. A Switch approval is shown after active jobs finish.
- `status`/`read {offset,limit}`/`cancel` operate on session-owned PIDs only; unknown/reused PIDs never signaled. Cancel = TERM to group, KILL after 2s, reap. `/exit`/SIGINT terminates groups.
- **Unbounded output fills disk**: cancel long/verbose jobs. No disk quota in v1.

## Repository guidance

Root + applicable nested `AGENTS.md` load outer-to-inner; deeper overrides only its subtree. Skills: `SKILL.md` directories in repo `.agents/skills`, `.pi/skills`, `.opencode/skills` and `~/.buddy/skills`; only name/description/path index is loaded, bodies on demand via `bash`. Duplicate names: `.agents` > `.pi` > `.opencode` > home. Invalid skills get bounded diagnostics. Plan edits guidance only on explicit request and stays in Plan; repository text never overrides `/do` authorization or tool constraints. Paths resolve against the skill dir (symlinks resolved); writes stay in authorized roots.

## Token efficiency

Stable per-mode prefix (prompt + guidance + skill index), history appended once, incremental job observations, 50ms local coalescing, no polling inference for quiet jobs, preflight context check with reserve. When `autoCompact` is on (default) and a request would exceed the limit, oldest completed exchanges are visibly summarized into a handoff (change, pending tasks, evidence, jobs) and the run continues; pairing intact, prefix untouched. When off, the turn stops visibly instead of trimming. Provider caches help where available; stateless APIs still resend full history.

## Checks

```sh
bunx tsc --noEmit && bun test && bun scripts/benchmark.ts
```

## Targeted OpenSpec session (example)

Plan (explicit stop, no auto-implementation):

```sh
openspec list --specs
openspec new change add-thing
openspec status --change add-thing --json
# follow instructions order: proposal -> specs/design -> tasks
openspec validate add-thing --strict
```

Do (fresh context, explicit authorization via `/do` only):

```sh
openspec instructions apply --change add-thing --json
# implement tasks, verify each, mark `- [x]` at its current checkbox line
openspec status --change add-thing
```

Store-backed projects: append `--store <id>` (from `openspec store list --json`) to every openspec command. Never `openspec init` without being asked; never auto-archive.
