# OPSX agent rollout: verification and reconciliation

This record accompanies the `add-opsx-agents` change. It captures verification
results, migration behavior, the approval flow, and reconciliation of earlier
unarchived deltas. It contains no secrets or private prompt bodies.

## Commands and mapping

- Agents: `/explore`, `/propose`, `/update [change]`, `/apply <change>`.
- Legacy aliases: `/plan [change]` = Propose; `/do <change>` = Apply (explicit
  user authorization in both cases). Selection with live owned jobs is refused.
- Model mapping: legacy `plan` config serves Explore, Propose and Update;
  legacy `do` config serves Apply. Optional `agents.<id>` overrides win without
  rewriting existing config. Status records add `agent` while keeping the
  external `mode` field as `plan`/`do`.

## Prompts and migration

The shared `~/.buddy/system.md` and four built-in agent prompts
`~/.buddy/agents/*.md` are Buddy-owned generated assets. Every startup/rebuild
regenerates them atomically from canonical definitions with 0600 permissions,
overwriting stale, edited or contaminated content; upgraded installs therefore
self-heal and no active prompt carries "You are Plan"/"You are Do",
single-tool, or `/do`-only authorization text. An explicit per-agent opt-out
(`"userOwnedPrompts": ["<id>", ...]` in `config.json`) preserves that file and
prints a startup notice.

User-authored customization belongs in `~/.buddy/agents/<id>.local.md`, which
is never overwritten by rebuilds and is appended beneath the controlling rules
in composed requests. On the first upgrade, only legacy lines differing from
the shipped stock Plan/Do templates are seeded once into these local guidance
files (Plan-derived lines to Explore/Propose/Update, Do-derived lines to Apply);
stock templates seed nothing and legacy files stay intact for rollback. Legacy
fallback is no longer used for active prompts: a failed regeneration or read is
reported instead. Lines that conflict with the authorization boundary (e.g.
automatic switch/apply, skipped approval, auto-archive) remain subordinate to
the controlling rules and are surfaced as harness notices.

## Switch proposal and approval (no automatic Apply)

Propose and Update may call the minimal `switch` tool
`{ target: "apply", change: "<name>" }`. Receiving it never switches agents or
runs code: Buddy binds one proposal to the displayed change, resolved root/store
and source agent, pauses the loop and asks `yes/no`. Rejection, cancellation,
agent selection, EOF, SIGINT or any non-affirmative response clears it.
After `yes`, Buddy re-checks active jobs, root/store identity, change existence,
fresh `openspec status` and `openspec instructions apply`; blocked, missing,
changed or failed states stop visibly with no implementation. Only then does it
enter Apply and start the turn automatically. `/apply <change>` and its `/do`
alias are each a single explicit user authorization: they switch to Apply
immediately with the change's apply context preloaded; the user's next
instruction starts implementation — no second approval. If the apply state is
blocked, Buddy reports the blocker (`handoff blocked — no implementation
started`) and starts no implementation; the "approval-waiting" state belongs
only to the `switch` tool proposal.

## Security limitation

`bash` is unsandboxed and runs with the user's permissions. Agent boundaries
are prompt/workflow constraints, not filesystem isolation. Secrets are redacted
from status output and never enter model context from `auth.json`.

## Verification results

- `bunx tsc --noEmit`: pass.
- `bun test`: 126 tests across 12 files; all pass (one timing-sensitive legacy
  end-to-end test passes in isolation; it exceeded a 5s wall clock once under
  parallel load). New coverage is in `tests/opsx-agents.test.ts` and includes
  fresh/customized/conflicting/repeated-start prompt fixtures, config mapping,
  command/alias/roster/active-job behavior, shared-prefix snapshots, complete
  and split tool calls with per-ID results, and valid/rejected/blocked/stale
  handoff scenarios.
- `bun scripts/benchmark.ts`: local, provider-free measurements only. Reports
  tool-launch latency, agent-switch latency, and serialized prefix/request sizes
  for the Plan/Do baseline versus OPSX agents on identical fixtures. Provider
  input tokens and real request counts require provider fixtures; no fixed
  savings are claimed. The stable shared prefix may help where providers cache.
  Measured on 2026-12-08 (linux, bun v26.3.0, 5 runs): local agent switch p50
  ~461ms (roster CLI), tool launch p50 ~0.9ms. Identical fixtures: baseline
  prefix 34 estimated tokens / 716 serialized bytes with 1 tool; OPSX prefix
  742 estimated tokens / 4016 serialized bytes with 2 tools. OPSX uses more
  prompt bytes by design; switches add no provider call. Provider input tokens
  and real request counts were not measured.

## Reconciliation of earlier unarchived deltas

The `fix-agent-prompt-migration` delta supersedes `add-opsx-agents`'s
"Preserve existing configuration and prompts" requirement and its two
scenarios ("Upgrade with customized prompts" — custom Plan/Do guidance folded
into new agent prompts, and "Existing new agent prompt" — an existing agent
prompt is never overwritten). Built-in prompts are now regenerated on rebuild;
user customization is preserved separately in `.local.md` guidance (or via the
explicit `userOwnedPrompts` opt-out). Required order before main-spec sync:
archive and sync `add-buddy-repl`, `tighten-do-flow`, and `add-opsx-agents`
(with that delta reconciled to the rebuilt-prompt behavior) **before** syncing
`fix-agent-prompt-migration`, so main specs never carry both "never overwrite
agent prompts" and "rebuild built-in prompts". Until then, each change's delta
is authoritative for the current runtime; no main-spec sync is performed as
part of implementation.

The `fix-prompt-agent-label` delta supersedes `add-glyph-prompt`'s `prompt-style`
delta label scenarios, which assert a legacy `PLAN`/`DO` compatibility label in
the styled prompt. This change's `prompt-style` delta makes the styled label name
the active agent (`EXPLORE`/`PROPOSE`/`UPDATE`/`APPLY`) with no mode-label
fallback, while plain/piped `buddy(<mode>)> ` bytes are unchanged. Required order
before main-spec sync: reconcile `add-glyph-prompt`'s `prompt-style` scenarios to
the agent-label behavior (mirroring the `add-opsx-agents` /
`fix-agent-prompt-migration` reconciliation) **before** `add-glyph-prompt`
syncs, so main specs never carry both the `PLAN`/`DO` and agent-label label
contracts. Until then, this change's delta is authoritative for the current
runtime; no main spec sync is performed as part of implementation.

The unarchived `add-buddy-repl` and `tighten-do-flow` deltas describe the earlier
two-mode, single-tool behavior. This change intentionally supersedes those
contracts. Archive and sync them before syncing `add-opsx-agents` so main specs
do not carry both the old "exactly one tool / two modes" requirements and the
new four-agent/two-tool requirements. Required reconciliations:

- `bash-jobs`: "exactly one asynchronous model tool" becomes "bash plus the
  minimal `switch` proposal tool"; bash behavior itself is unchanged.
- `openspec-workflow`: two explicit modes become four prompt-based agents with
  `/plan` and `/do` retained as aliases; explicit authorization remains.
- `provider-sessions`: per-mode prompts/config map to shared+agent prompts and
  the plan/do-to-agent model mapping; provider/auth behavior is unchanged.
- `change-handoff`: roster and one-shot apply handoff now apply to agent
  selection and the approved switch, with post-approval revalidation added.
- `repository-guidance`: conflict wording generalizes from Plan-to-Do to the
  agent boundary and approval rule.

Until that archive/sync ordering is performed, this change's deltas are the
authoritative description of the current runtime; no main spec sync has been
run as part of implementation.

### Measured results (local, provider-free; 5 runs, identical fixtures)

- Tool launch p50 0.92ms, max 1.30ms (unchanged from baseline).
- Agent switch p50 461ms, max 534ms (includes fresh prefix + CLI roster).
- Baseline prefix ≈34 estimated tokens, 1 tool, 716 serialized request bytes.
- OPSX prefix ≈742 estimated tokens, 2 tools, 4016 serialized request bytes.
- Provider-reported input tokens and real request counts were not measured; no
  token or latency savings are claimed. The larger prefix reflects the shared
  rules + one focused agent prompt; switches add no separate provider call.
