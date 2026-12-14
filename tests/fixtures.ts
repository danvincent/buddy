import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Build a self-contained OpenSpec repo holding one ready, task-bearing change.
 * Tests that exercise switch/apply handoff use this instead of the live project
 * repo, whose active changes come and go as changes are archived.
 */
export function changeRepo(name = "fixture-change", tasks = ["Do the thing", "Do another thing"]): string {
  const root = mkdtempSync(join(tmpdir(), "buddy-fixture-"));
  const dir = join(root, "openspec", "changes", name);
  mkdirSync(join(dir, "specs", "fixture"), { recursive: true });
  writeFileSync(join(root, "openspec", "config.yaml"), "schema: spec-driven\n");
  writeFileSync(join(dir, ".openspec.yaml"), `schema: spec-driven\ncreated: 2026-12-09\n`);
  writeFileSync(join(dir, "proposal.md"), "# Proposal\n\n## Why\n\nFixture.\n\n## What Changes\n\nFixture.\n");
  writeFileSync(join(dir, "specs", "fixture", "spec.md"),
    "## ADDED Requirements\n\n### Requirement: Fixture\n\nThe system SHALL be a fixture.\n\n#### Scenario: Works\n\n- **WHEN** tested\n- **THEN** it works\n");
  writeFileSync(join(dir, "design.md"), "# Design\n\nFixture design.\n");
  writeFileSync(join(dir, "tasks.md"), "# Tasks\n\n" + tasks.map((t, i) => `- [ ] ${i + 1}.1 ${t}`).join("\n") + "\n");
  return root;
}
