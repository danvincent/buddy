# Proposal

## Why

Switching modes today leaves the model blind: after `/plan` or `/do <change>` it must discover OpenSpec changes itself through several bash round-trips, and a typical `/do` takes 2–3 prompts (`/do <change>`, apply, `<change>`) before implementation starts. Listing changes programmatically at switch time removes that friction.

## What Changes

- On every mode switch (`/plan`, `/do`), the harness runs `openspec list` and `openspec status` for the selected change via bash itself and injects a compact change roster (name, progress, recency) plus the selected change's planning state into the fresh mode context.
- `/do <change>` becomes one-shot: it validates the change exists, records explicit user authorization, switches mode, preloads the apply instructions (task list, progress, blocked state), and hands the model everything needed to start implementing immediately — no discovery prompts.
- `/do` with no argument and no selected change lists available changes and asks which to apply instead of erroring with bare usage.
- Unresolvable roots, missing CLIs, or unknown change names produce an actionable message and leave the mode unchanged.

## Capabilities

### New Capabilities

- `change-handoff`: Programmatic OpenSpec change listing on mode switch and one-shot `/do` with preloaded apply context.

### Modified Capabilities

None. Main spec inventory is empty; related `openspec-workflow` behavior lives only in the unarchived `add-buddy-repl` change, not in main specs.

## Impact

REPL command handling (`handleCommand`), mode-switch flow, and the `/do` path; no provider, job, display, or guidance changes. Uses the installed OpenSpec CLI through the existing single `bash` tool. Token cost shifts from multi-turn model-driven discovery to one harness-built roster per switch.
