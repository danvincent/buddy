# Design

## Context

See proposal.md for motivation. Today `Repl.turn` streams every assistant text delta straight to `onOutput`, prints `formatMetrics` after each provider round, and prints `formatJobBlock` excerpts after tool dispatches (`src/repl.ts`). `Repl.dispatch` launches tools but does not emit per-call screen lines; tool-call data (`name`, `arguments`) is available there. Config (`src/config.ts`) already validates an optional top-level `prompt` object; `display` is a new, independent top-level object. `maximal`/default screen output and all non-screen behavior (history, status reporting, prompt, turn result) must remain byte-identical. The existing `prompt.style: "minimal"` name is unrelated and must not be conflated with `display.mode: "minimal"`.

## Goals / Non-Goals

**Goals:**
- Add `display.mode` (`default`|`minimal`) with strict validation and a default that preserves current behavior.
- In minimal mode, reduce screen output to chronological timestamped tool-call and token-usage lines; suppress model prose, job excerpts, and verbose metrics on screen.
- Classify bash calls as `read`/`edit`/`run`/`job`/`status` via a safe, non-executing heuristic.
- Keep full assistant text in model history and the turn result; leave status/prompt/errors/approval untouched.

**Non-Goals:**
- Changing model-visible tools, system/agent prompts, or authorization boundaries.
- Suppressing history, logs, `bash read`, status OSC/file records, harness/errors, or the switch-approval prompt.
- Running or parsing arbitrary command output to classify it (classification uses the command string and operation only).
- Redesigning the default display or the prompt-style system.

## Decisions

1. **New top-level `display.mode`, not reuse of `prompt.style`.** `prompt.style` already controls the input line and has a `minimal` value; overloading it would conflate two independent UI knobs. `display.mode` defaults to `default`. Validation rejects non-strings and values outside `default|minimal` before inference, matching the `prompt.style` validation pattern. Alternative considered: an env var — rejected because config is the established, persisted UI surface and tests already exercise config validation.

2. **Gate output at emission sites in `Repl`, not by intercepting `onOutput`.** Streamed text (`ev.text` loop), `formatMetrics`, and job-block output each have a distinct `onOutput` call in `turn`. Branching at each site is explicit and keeps default mode byte-identical. Alternative: a filtering wrapper around `onOutput` — rejected because it cannot distinguish prose from required notices and would risk dropping errors.

3. **Emit tool lines from `dispatch` with call metadata.** `dispatch` already receives every `ToolCall` with `name` and `arguments`. Emit one timestamped line per call there, before/around launch, with a label derived from a pure `classifyBash` helper. This avoids scraping job output. Alternative: derive lines from `JobView` — rejected because it cannot represent `status`/`read`/`cancel` or `switch` calls and would tie the line to job output.

4. **Heuristic classification, non-executing.** For a `bash` call, `status`/`read`/`cancel` → `read`; `execute` → `edit` if the command string matches write-like patterns (shell redirection `>`/`>>`, or commands such as `tee`, `sed -i`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `chmod`, `echo ... >`, heredocs), otherwise `run`. A `switch` call → `switch`. Classification is best-effort and documented as such; it never runs the command. Alternative: running the command in a sandbox — impossible and unsafe. Alternative: asking the model for a label — changes tool schema and prompt, out of scope.

5. **Timestamp format.** Use ISO-8601 UTC (`new Date().toISOString()`), the same canonical form used by `status.json` `ts`. Each minimal line begins with `[<iso>]`, then the label and safe metadata (pid when available for bash execute). No free-form model text enters these lines. Alternative: locale time — rejected for nondeterminism in tests and logs.

6. **Reuse formatters in `display.ts`.** Add `formatToolLine` and `formatTokenLine` (plus `classifyBash`) beside `formatJobBlock`/`formatMetrics`, so tests can unit-test formatting and the Repl just calls them. Color reuse: `paint(..., "command", color)` so TTY coloring stays consistent and piped output stays plain.

7. **Token line keeps usage semantics.** Minimal token line reports provider `inTok`/`outTok` when present, otherwise labeled estimates, with the same values already computed in `turn`. It omits tok/s, elapsed, and job count to reduce width; a timestamp is added.

## Risks / Trade-offs

- [Classification is heuristic and can mislabel complex commands (e.g. a script that writes files without a matched pattern)] → Document as best-effort; lines are for human browsing only, full command and output remain in history/logs/readable via `bash read`.
- [Hidden prose could confuse users who expect an answer on screen] → The turn result is still returned and shown by the REPL loop as before; only the streamed intermediate text is suppressed. Documented in README.
- [Two "minimal" names (`prompt.style` vs `display.mode`)] → Distinct keys and docs; validation errors name the key (`display.mode`) explicitly.
- [Non-TTY minimal output still prints timestamped lines] → Intended; piped output follows the same content rules in plain text, matching the existing "plain fallback" principle.

## Migration Plan

Additive config key with a backward-compatible default; no migration needed. Rollback is removing `display.mode` from config (or setting `default`). Tests cover both modes; no data changes.

## Risks / Trade-offs

(see above)

## Open Questions

None. Recorded interpretation: "hide thinking" means suppressing streamed model prose on screen (history and turn result retain full text), and bash classification is a best-effort string heuristic, never command execution.
