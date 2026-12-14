import { execFileSync } from "node:child_process";

export interface ChangeEntry {
  name: string; completedTasks: number; totalTasks: number; lastModified: string; status?: string;
}
export interface ChangeList { root: string | null; changes: ChangeEntry[]; }

// Synchronous bounded CLI call. Never throws raw exec errors: failures come
// back as messages so mode switches degrade instead of crashing.
export function runOpenspec(args: string[], cwd: string, timeoutMs = 8000): { ok: true; out: string } | { ok: false; message: string } {
  try {
    const out = execFileSync("openspec", args, { cwd, timeout: timeoutMs, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, out };
  } catch (e: any) {
    const stdout = typeof e?.stdout === "string" ? e.stdout : "";
    // The CLI prints JSON even on failure (e.g. no root); prefer that.
    if (stdout.trim().startsWith("{")) return { ok: true, out: stdout };
    const stderr = typeof e?.stderr === "string" ? e.stderr.trim().split("\n").pop() : "";
    if (/ENOENT|not found/i.test(String(e?.message)) || e?.code === "ENOENT")
      return { ok: false, message: "openspec CLI not found on PATH" };
    return { ok: false, message: stderr || (e as Error)?.message || "openspec call failed" };
  }
}

export function parseChangeList(jsonText: string): ChangeList {
  const j = JSON.parse(jsonText) as any;
  const root = j?.root?.path ?? null;
  const changes = Array.isArray(j?.changes) ? j.changes.map((c: any) => ({
    name: String(c.name ?? "?"),
    completedTasks: Number(c.completedTasks ?? 0),
    totalTasks: Number(c.totalTasks ?? 0),
    lastModified: String(c.lastModified ?? ""),
    status: typeof c.status === "string" ? c.status : undefined,
  })) : [];
  return { root, changes };
}

export function listChanges(cwd: string): ChangeList | { error: string } {
  const r = runOpenspec(["list", "--json"], cwd);
  if (!r.ok) return { error: r.message };
  try {
    return parseChangeList(r.out);
  } catch {
    return { error: "unreadable openspec list output" };
  }
}

export function relativeTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "unknown age";
  const mins = Math.max(0, Math.floor((now - t) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export const ROSTER_LIMIT = 8;

// Compact roster for mode-switch context. Newest first, capped, with a total.
export function formatRoster(list: ChangeList, limit = ROSTER_LIMIT, now = Date.now()): string {
  if (!list.root) return "OpenSpec: no project root here — planning commands will ask how to proceed, nothing is created automatically.";
  if (!list.changes.length) return "OpenSpec changes: none.";
  const sorted = [...list.changes].sort((a, b) => (b.lastModified < a.lastModified ? -1 : 1));
  const lines = sorted.slice(0, limit).map((c) => `- ${c.name} ${c.completedTasks}/${c.totalTasks} tasks, ${relativeTime(c.lastModified, now)}`);
  if (sorted.length > limit) lines.push(`… +${sorted.length - limit} more`);
  return `OpenSpec changes (${sorted.length}):\n${lines.join("\n")}`;
}

// One-shot apply handoff for `/do <change>`: task list, progress, blocked
// state, and the context-file paths the model must read. Bounded for context.
export interface ApplyHandoff { ready: boolean; text: string }
export function parseApplyHandoff(jsonText: string, maxTasks = 10, maxFiles = 12): ApplyHandoff {
  const j = JSON.parse(jsonText) as any;
  const name = String(j?.changeName ?? "?");
  const p = j?.progress ?? {};
  const total = Number(p.total ?? 0);
  const complete = Number(p.complete ?? 0);
  const state = String(j?.state ?? "unknown");
  const tasks = Array.isArray(j?.tasks) ? j.tasks : [];
  const pending = tasks.filter((t: any) => !t.done);
  const lines = [`[openspec apply ${name}] ${complete}/${total} tasks complete (${state})`];
  const shown = pending.slice(0, maxTasks);
  for (const t of shown) {
    const desc = String(t?.description ?? "").slice(0, 160);
    lines.push(`- [ ] ${desc}`);
  }
  if (pending.length > shown.length) lines.push(`… +${pending.length - shown.length} more tasks`);
  if (Array.isArray(j?.missingArtifacts) && j.missingArtifacts.length)
    lines.push(`missing: ${j.missingArtifacts.join(", ")}`);
  if (j?.contextFiles && typeof j.contextFiles === "object") {
    const files: string[] = [];
    for (const v of Object.values(j.contextFiles)) for (const f of (Array.isArray(v) ? v : [])) files.push(String(f));
    for (const f of files.slice(0, maxFiles)) lines.push(`read: ${f}`);
    if (files.length > maxFiles) lines.push(`… +${files.length - maxFiles} more files`);
  }
  if (j?.instruction) lines.push(String(j.instruction).split("\n")[0]);
  return { ready: state !== "blocked", text: lines.join("\n") };
}

export function applyHandoff(change: string, cwd: string): ApplyHandoff | { error: string } {
  const r = runOpenspec(["instructions", "apply", "--change", change, "--json"], cwd);
  if (!r.ok) return { error: r.message };
  try {
    return parseApplyHandoff(r.out);
  } catch {
    return { error: "unreadable openspec apply output" };
  }
}
