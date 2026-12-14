# Design

## Context

See proposal.md for motivation and specs/change-handoff/spec.md for behavior contracts. Today's `handleCommand` (`src/repl.ts`) switches mode, clears history, and returns a one-line `mode=... change=...` string; the model must then discover changes itself via `bash` (`openspec list`, `status`, `instructions apply`), which costs the 2–3 prompts this change removes. The REPL already rebuilds a fresh mode conversation per switch and runs OpenSpec CLI calls through the single `bash` tool; this design reuses both.

## Goals / Non-Goals

**Goals:** Mode switches that arrive with change context preloaded; one-shot `/do <change>` that starts implementation on the first model turn; no silent behavior change when OpenSpec is absent.

**Non-Goals:** No transcript persistence across processes (each switch still starts a fresh history; compaction still covers long runs). No auto-apply: the model still executes every implementation step. No new tool or config surface.

## Decisions

### 1. Harness-built roster injected at switch time
`handleCommand` runs `openspec list --json` itself (via the internal job runner, not a model tool call) on every `/plan` and `/do`, formats the top entries (name, completed/total, recency), and prepends the roster to the fresh mode history as a harness message. Alternatives: a model-visible `openspec` tool (rejected: expands the one-tool contract) or leaving discovery to the model (status quo, rejected per the complaint).

### 2. One-shot `/do` preloads apply state
`/do <change>` validates the name against the roster (unknown → list + ask, mode unchanged), records `userAuthorizedDo`, switches mode, then runs `openspec instructions apply --change` through the internal runner and appends the returned task list/progress/blocked state to the handoff. The first model turn therefore contains everything `system-do.md` needs. `/do` bare with no selection lists changes and asks instead of printing bare usage.

### 3. Degraded access is explicit and side-effect free
Unresolvable root, missing CLI binary, or CLI failure → actionable message, mode unchanged, no `openspec init`, no artifact writes. This reuses the existing no-root behavior already specified for Plan; the roster simply reports the same condition at switch time.

## Risks / Trade-offs

- [Roster staleness within a long session] → Rebuilt on every switch; mid-turn change edits are picked up at the next switch or via explicit reads, same as guidance fingerprints.
- [Large change lists bloat context] → Cap roster entries (recent first) with a total count line; full list remains one explicit read away.
- [CLI latency on every switch] → Two local subprocess calls; measured in the benchmark task, with a fallback to best-effort (empty roster + notice) on timeout rather than blocking the switch.

## Migration Plan

No migration. Behavior activates on next start; no config, no stored state, no dependency changes.
