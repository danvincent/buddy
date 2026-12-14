import { readFile, stat } from "node:fs/promises";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export interface GuidanceFile { path: string; content: string; fingerprint: string; }
export interface SkillMeta { name: string; description: string; path: string; root: string; }

const ROOTS = [".agents/skills", ".pi/skills", ".opencode/skills"] as const;

export function findRepoRoot(start = process.cwd()): string {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, ".git")) || existsSync(join(d, "openspec")) || existsSync(join(d, "package.json"))) return d;
    const p = dirname(d);
    if (p === d) return resolve(start);
    d = p;
  }
}

// Outer-to-inner: root AGENTS.md first, then nested down to targetDir.
export async function loadAgentsChain(repoRoot: string, targetDir = repoRoot): Promise<GuidanceFile[]> {
  const rel = relative(repoRoot, resolve(targetDir));
  const parts = rel.startsWith("..") || rel === "" ? [] : rel.split("/").filter(Boolean);
  const dirs = [repoRoot, ...parts.map((_, i) => join(repoRoot, ...parts.slice(0, i + 1)))];
  const out: GuidanceFile[] = [];
  for (const d of dirs) {
    const p = join(d, "AGENTS.md");
    if (!existsSync(p)) continue;
    const content = await readFile(p, "utf8");
    const s = await stat(p);
    out.push({ path: p, content, fingerprint: `${s.size}:${s.mtimeMs}` });
  }
  return out;
}

// Minimal frontmatter parse: --- block with name:/description:. No full YAML.
export function parseSkillMeta(text: string): { name?: string; description?: string } {
  if (!text.startsWith("---")) return {};
  const end = text.indexOf("\n---", 3);
  if (end < 0) return {};
  const head = text.slice(3, end);
  const out: Record<string, string> = {};
  let key = "";
  for (const line of head.split("\n")) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (m) { key = m[1]; out[key] = m[2].trim(); }
    else if (key && /^\s+\S/.test(line)) out[key] += " " + line.trim();
  }
  return { name: out.name, description: out.description };
}

export function discoverSkills(repoRoot: string, buddyHome: string): { skills: SkillMeta[]; diagnostics: string[] } {
  const skills: SkillMeta[] = [];
  const diagnostics: string[] = [];
  const seen = new Set<string>();
  const roots: { dir: string; precedence: number }[] = [
    ...ROOTS.map((r, i) => ({ dir: join(repoRoot, r), precedence: i })),
    { dir: join(buddyHome, "skills"), precedence: ROOTS.length },
  ];
  for (const { dir, precedence } of roots) {
    if (!existsSync(dir)) continue;
    let entries: string[];
    try { entries = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); }
    catch { diagnostics.push(`unreadable skills dir ${dir}`); continue; }
    for (const e of entries) {
      const p = join(dir, e, "SKILL.md");
      if (!existsSync(p)) continue;
      let text: string;
      try { text = realpathSync(p) && require("node:fs").readFileSync(p, "utf8"); }
      catch { diagnostics.push(`unreadable skill ${p}`); continue; }
      const meta = parseSkillMeta(text);
      if (!meta.name || !meta.description) { diagnostics.push(`invalid skill metadata ${p}`); continue; }
      if (seen.has(meta.name)) continue; // earlier root wins
      seen.add(meta.name);
      skills.push({ name: meta.name, description: meta.description, path: p, root: dir });
      void precedence;
    }
  }
  return { skills, diagnostics };
}

export function skillIndexText(skills: SkillMeta[]): string {
  if (!skills.length) return "(no skills installed)";
  return skills.map((s) => `- ${s.name}: ${s.description} [${s.path}]`).join("\n");
}

// Resolve references against skill dir; follows symlinks but stays explicit.
export function resolveSkillRef(skillPath: string, ref: string, allowedRoots: string[]): string {
  const base = resolve(dirname(skillPath), ref);
  let real = base;
  try { real = realpathSync(base); } catch {}
  // Fail closed: a resolved reference outside every authorized root is rejected.
  const target = resolve(real);
  const roots = allowedRoots.map((r) => resolve(r));
  if (!roots.some((r) => target === r || target.startsWith(r + "/")))
    throw new Error(`skill reference escapes authorized roots: ${ref}`);
  return real;
}

// Conflicting repository instructions must not override harness authorization.
export function checkGuidanceConflicts(text: string): string | null {
  if (/automatically\s+(enter|switch to)\s+do|skip\s+\/do\s+authorization|auto-?archive/i.test(text))
    return "repository guidance conflicts with explicit Plan-to-Do boundary; harness boundary wins";
  return null;
}
