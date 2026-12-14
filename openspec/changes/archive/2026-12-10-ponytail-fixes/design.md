# Design

## Context

See proposal.md Why. Buddy runs shell jobs with the full process environment, resolves skill refs without enforcing roots, waits on one-shot process events in cancel, leaves raw mode on for masked key entry, and labels any `>` as a write. All fixes are local to `src/` with no config or dependency changes. Specs define the new observable behavior.

## Goals / Non-Goals

**Goals:**
- Close the key-leak path through job env and job observations.
- Make cancel and shutdown settle even under double-cancel and SIGINT storms.
- Keep the terminal usable after an aborted key prompt.
- Reject out-of-roots skill refs, including via symlink.
- Correct the `=>` label and drop the dead helper.

**Non-Goals:**
- No async rewrite of the OpenSpec CLI calls (finding 5 stays advisory; out of scope for this change).
- No new redaction vocabulary beyond the existing secret patterns plus known key values.
- No sandboxing of bash itself; the boundary stays prompt-level as documented.

## Decisions

- **Scrub env at spawn, not at read.** Pass an explicit `env` object to `spawn` in `JobManager.execute` that drops `OPENCODE_API_KEY` and `UNSLOTH_API_KEY` (keep the rest of `process.env`). Rationale: the leak dies at the source; redaction of observations is defense in depth. Alternative (redact only) rejected: `env` output would still carry live keys to the provider if redaction missed a format.
- **Redact observations with known secrets.** Apply the existing `redactSecrets` plus the configured key values to the model-visible `[jobs]` text in `coalesceObservations`/dispatch, not to the private log. Alternative (redact the log too) rejected: the log is the local evidence trail and stays private on disk.
- **Share one exit promise per job for cancel.** Store the in-flight cancel promise on the job record; a second cancel awaits the same promise instead of adding a new `once("exit")`. Rationale: smallest change that removes the missed-event hang. Alternative (polling state) rejected: noisier and still racy.
- **Restore raw mode in a `finally`-style path.** Wrap the masked-prompt data handler so Ctrl-C restores `setRawMode(false)`, removes the listener, then exits. Rationale: one choke point covers Enter and interrupt alike.
- **Throw on outside-root refs.** In `resolveSkillRef`, compare the symlink-resolved path against every entry of `allowedRoots` and throw when none contains it. Rationale: fail-closed with a five-line check; callers already surface thrown errors as diagnostics.
- **`=>` guard before the redirection test.** In `classifyBash`, strip or exempt `=>` before testing for `>`/`>>`. Rationale: one-line display fix with no behavior change elsewhere.
- **Delete `toolResultsToMsg`.** Only the plural form is used; removal is pure lean.

## Risks / Trade-offs

- [Risk] Scrubbed env breaks a job that legitimately needs the key (e.g. user runs an opencode CLI inside a job) → Mitigation: document that jobs no longer inherit provider keys; user can pass an explicit value per command if they choose.
- [Risk] Redaction over-matches and hides useful output → Mitigation: reuse the existing bounded secret patterns plus exact key values only; logs keep the full text.
- [Risk] Cancel-promise sharing masks a genuinely stuck kill → Mitigation: keep the existing 2s TERM→KILL escalation unchanged.

## Migration Plan

- No migration. Land, run `bunx tsc --noEmit && bun test`, and verify `openspec validate --change ponytail-fixes` passes. Rollback is revert of the change.
