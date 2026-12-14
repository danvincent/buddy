import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkGuidanceConflicts, discoverSkills, loadAgentsChain, parseSkillMeta, resolveSkillRef, skillIndexText } from "../src/guidance.js";

const tmp = () => mkdtempSync(join(tmpdir(), "bg-"));

describe("guidance", () => {
  test("nested precedence + unrelated subtree excluded", async () => {
    const r = tmp();
    writeFileSync(join(r, "AGENTS.md"), "root rules");
    mkdirSync(join(r, "a", "b"), { recursive: true });
    writeFileSync(join(r, "a", "AGENTS.md"), "a rules");
    const chain = await loadAgentsChain(r, join(r, "a", "b"));
    expect(chain.map((c) => c.path)).toEqual([join(r, "AGENTS.md"), join(r, "a", "AGENTS.md")]);
    const other = await loadAgentsChain(r, r);
    expect(other).toHaveLength(1);
  });
  test("conflict detection preserves authorization", () => {
    expect(checkGuidanceConflicts("please automatically enter do mode")).toMatch(/harness boundary/);
    expect(checkGuidanceConflicts("normal rules")).toBeNull();
  });
  test("skill discovery precedence + invalid entries", () => {
    const r = tmp(); const home = tmp();
    for (const d of [".agents/skills/dup", ".pi/skills/dup", ".opencode/skills/ok", ".agents/skills/bad"]) {
      mkdirSync(join(r, d), { recursive: true });
      const valid = !d.endsWith("bad");
      writeFileSync(join(r, d, "SKILL.md"), valid ? `---\nname: ${d.includes("dup") ? "dup" : "ok"}\ndescription: desc ${d}\n---\nbody` : "no frontmatter");
    }
    mkdirSync(join(home, "skills", "user"), { recursive: true });
    writeFileSync(join(home, "skills", "user", "SKILL.md"), "---\nname: user\ndescription: u\n---\n");
    const { skills, diagnostics } = discoverSkills(r, home);
    expect(skills.find((s) => s.name === "dup")?.root).toContain(".agents");
    expect(skills.find((s) => s.name === "ok")).toBeTruthy();
    expect(diagnostics.join()).toMatch(/invalid skill/);
    expect(skillIndexText(skills)).toMatch(/dup/);
    expect(skillIndexText([])).toMatch(/no skills/);
  });
  test("absent dirs normal; symlink refs resolved", () => {
    const { skills } = discoverSkills(tmp(), tmp());
    expect(skills).toEqual([]);
    const r = tmp();
    mkdirSync(join(r, "s"), { recursive: true });
    writeFileSync(join(r, "real.md"), "x");
    symlinkSync(join(r, "real.md"), join(r, "s", "link.md"));
    expect(resolveSkillRef(join(r, "s", "SKILL.md"), "link.md", [r])).toBe(join(r, "real.md"));
  });
  test("outside-root refs rejected, including via symlink", () => {
    const r = tmp();
    mkdirSync(join(r, "s"), { recursive: true });
    writeFileSync(join(r, "real.md"), "x");
    symlinkSync(join(r, "real.md"), join(r, "s", "link.md"));
    expect(resolveSkillRef(join(r, "s", "SKILL.md"), "link.md", [r])).toBe(join(r, "real.md"));
    expect(() => resolveSkillRef(join(r, "s", "SKILL.md"), "../outside.md", [join(r, "s")])).toThrow(/authorized roots/);
  });
  test("frontmatter minimal parse", () => {
    expect(parseSkillMeta("plain")).toEqual({});
    expect(parseSkillMeta("---\nname: a\ndescription: b\n---\n")).toEqual({ name: "a", description: "b" });
  });
  test("shipped skills use real Buddy commands in handoff text", () => {
    const skillsDir = fileURLToPath(new URL("../.pi/skills/", import.meta.url));
    const files = readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(skillsDir, d.name, "SKILL.md"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/\/opsx-(?:apply|propose|update|explore|archive|sync)\b/);
    }
    const probe = readFileSync(join(skillsDir, "openspec-propose", "SKILL.md"), "utf8");
    expect(probe).toMatch(/\/apply <change>/);
    expect(probe).toMatch(/no second approval/);
  });
});
