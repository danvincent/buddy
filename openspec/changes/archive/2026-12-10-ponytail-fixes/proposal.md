# Proposal

## Why

A senior review of the Buddy codebase found three shipping risks (secret leak to providers, a hanging cancel path, a broken terminal after login interrupt) plus an unenforced skill path check. Fixing them now keeps keys safe and exit/login reliable.

## What Changes

- Scrub auth keys from child job environments and stop job output carrying secrets into model history.
- Make repeated job cancellation idempotent so double-cancel and shutdown never hang.
- Restore terminal raw mode when the masked key prompt is interrupted.
- Enforce `allowedRoots` in skill reference resolution so skills cannot escape authorized roots.
- Fix the minimal-display write classifier so `=>` is not labeled as a file write.
- Remove the dead `toolResultsToMsgs` singular helper.
- Add regression tests for double-cancel, terminal restore, and skill-root enforcement.

## Capabilities

### New Capabilities

- None. All work is corrections to existing specified behavior.

### Modified Capabilities

- `bash-jobs`: job environment must not carry auth keys; repeated cancel must be idempotent.
- `provider-sessions`: secrets must not reach model context through job output; masked key prompt must leave the terminal usable on interrupt.
- `repository-guidance`: skill reference resolution must enforce authorized roots.
- `minimal-display`: write classification must not treat `=>` as a file write.

## Impact

- Affected code: `src/jobs.ts`, `src/main.ts`, `src/guidance.ts`, `src/display.ts`, `src/conversation.ts`, `src/repl.ts` (if job observation redaction lives there).
- No API or config shape changes. No new dependencies.
- Behavior changes are fail-closed: scrubbed env, rejected outside-root refs, corrected labels.
