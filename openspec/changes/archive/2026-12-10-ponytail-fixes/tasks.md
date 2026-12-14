# Tasks

## 1. Secret containment (jobs + observations)

- [x] 1.1 Scrub `OPENCODE_API_KEY` and `UNSLOTH_API_KEY` from the env passed to `spawn` in `src/jobs.ts` and verify `env` output in a job contains neither value.
- [x] 1.2 Redact known secret values from model-visible job observations (`src/conversation.ts` coalesce path) using existing `redactSecrets` plus configured keys, verify a job printing a fake key reaches history only in redacted form while the private log keeps full bytes.
- [x] 1.3 Update the README/docs claim about job env to match the scrubbed behavior and verify the stated rule by running the `env` job check above.

## 2. Cancel and terminal robustness

- [x] 2.1 Share one in-flight cancel promise per job in `src/jobs.ts` so a second cancel awaits the same outcome, verify two concurrent `cancel(pid)` calls both resolve to a terminal state with no hang.
- [x] 2.2 Restore terminal raw mode on Ctrl-C in the masked key prompt (`src/main.ts`), verify interrupting the prompt leaves the terminal echoing normally.
- [x] 2.3 Add regression tests for double-cancel and prompt-interrupt restore and verify `bun test` covers both paths.

## 3. Skill refs, classifier, and lean cleanup

- [x] 3.1 Enforce `allowedRoots` in `resolveSkillRef` (`src/guidance.ts`), rejecting symlink-escaped paths, and verify a traversal ref throws while an inside-root ref still resolves.
- [x] 3.2 Exempt `=>` from the write-redirect test in `classifyBash` (`src/display.ts`) and verify `node -e "f=>f"` classifies as `run` while `echo hi > file` still classifies as `edit`.
- [x] 3.3 Delete dead `toolResultsToMsg` from `src/conversation.ts` and verify `bunx tsc --noEmit && bun test` plus `openspec validate --change ponytail-fixes` all pass.
