import type { JobManager } from "./jobs.js";
import { MAX_AUTO_BYTES } from "./jobs.js";
import { redactSecrets } from "./config.js";
import type { ChatMsg, ToolCall } from "./providers.js";

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimateMessages(m: ChatMsg[]): number {
  return m.reduce((n, x) => n + estimateTokens(x.content) + 8, 0);
}

// Stable prefix: prompt + guidance, built once per mode/guidance fingerprint.
export function buildPrefix(prompt: string, guidance: string[], skillsIndex: string): string {
  return [prompt, ...guidance, `Available skills (read bodies on demand via bash):\n${skillsIndex}`].join("\n\n---\n\n");
}

export interface Budget { maxTokens: number; reserve?: number; }
export function preflightCheck(msgs: ChatMsg[], b: Budget): { ok: true; estimated: number } | { ok: false; estimated: number; message: string } {
  const reserve = b.reserve ?? Math.max(2048, Math.floor(b.maxTokens * 0.1));
  const estimated = estimateMessages(msgs);
  if (estimated + reserve > b.maxTokens)
    return { ok: false, estimated, message: `context limit: estimated ${estimated} + reserve ${reserve} exceeds ${b.maxTokens}; start a fresh targeted session/change instead of trimming required evidence` };
  return { ok: true, estimated };
}

// Auto compaction: summarize oldest completed exchanges, keep newest that fit.
// Cuts only before "user"/"assistant" messages, never before "tool" (pairing intact).
export interface HandoffMeta { change: string | null; extra?: string[]; }
export function compactHistory(history: ChatMsg[], keepTokens: number, meta: HandoffMeta): { messages: ChatMsg[]; compacted: number; toolCalls: number; notice: string } {
  if (history.length <= 2) return { messages: history, compacted: 0, toolCalls: 0, notice: "" };
  // Walk from newest; keep messages while within budget; stop at a safe boundary.
  let used = 0;
  let keepFrom = history.length;
  for (let i = history.length - 1; i >= 0; i--) {
    used += estimateTokens(history[i].content) + 8;
    if (used > keepTokens) break;
    if (history[i].role !== "tool") keepFrom = i;
  }
  if (keepFrom >= history.length) keepFrom = history.length - 1; // always keep newest (current user text)
  const dropped = history.slice(0, keepFrom);
  if (!dropped.length) return { messages: history, compacted: 0, toolCalls: 0, notice: "" };
  const tools = dropped.filter((m) => m.role === "tool").length;
  const goals = dropped.filter((m) => m.role === "user").slice(0, 3).map((m) => m.content.slice(0, 200));
  const lastAssistant = [...dropped].reverse().find((m) => m.role === "assistant");
  const lines = [
    `[context compaction: ${dropped.length} older messages summarized, ${tools} tool exchanges]`,
    ...(meta.change ? [`Change: ${meta.change}`] : []),
    ...(goals.length ? ["Earlier goals:", ...goals.map((g) => `- ${g}`)] : []),
    ...(lastAssistant?.content ? [`Last assistant note: ${lastAssistant.content.slice(-300)}`] : []),
    ...(meta.extra ?? []),
  ];
  const summary: ChatMsg = { role: "user", content: lines.join("\n") };
  return {
    messages: [summary, ...history.slice(keepFrom)],
    compacted: dropped.length, toolCalls: tools,
    notice: `[compacted ${dropped.length} older messages into summary; continuing]`,
  };
}

// Batch: validate all tool calls from one completed response, launch executes together.
export async function dispatchBatch(jobs: JobManager, calls: ToolCall[], cwd: string, redactExtra: string[] = []): Promise<{ id: string; ok: boolean; output: string }[]> {
  const { validateBashArgs } = await import("./jobs.js");
  const out: { id: string; ok: boolean; output: string }[] = [];
  // First pass validates everything without spawning; second pass launches executes.
  for (const c of calls) {
    const v = validateBashArgs(c.name, c.arguments);
    if (!v.ok) { out.push({ id: c.id, ok: false, output: `tool error: ${v.error}` }); }
    else out.push({ id: c.id, ok: true, output: "" });
  }
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i];
    const v = validateBashArgs(c.name, c.arguments);
    if (!v.ok) continue;
    const a = v.args;
    try {
      if (a.operation === "execute") {
        const r = jobs.execute(a.command!, a.cwd ?? cwd);
        out[i]!.output = `started pid=${r.pid} log=${r.logPath}`;
      } else if (a.operation === "status") {
        out[i]!.output = JSON.stringify(jobs.status(a.pid!));
      } else if (a.operation === "read") {
        const s = await jobs.read(a.pid!, a.offset, a.limit ?? MAX_AUTO_BYTES);
        out[i]!.output = redactSecrets(s.bytes + (s.omitted ? `\n[omitted ${s.omitted} bytes; log ${s.logPath}]` : "") + `\n[state=${s.state}]`, redactExtra);
      } else {
        out[i]!.output = JSON.stringify(await jobs.cancel(a.pid!));
      }
    } catch (e) { out[i]!.ok = false; out[i]!.output = `tool error: ${(e as Error).message}`; }
  }
  return out;
}

// Coalesce ready job events into one follow-up observation; no inference polling.
// Returns both the full observation text (for history) and structured per-job
// views (for collapsed display). History keeps everything; display may excerpt.
export interface JobView {
  pid: number; op: string; state: string; exitCode: number | null;
  bytes: string; omitted: number; logPath: string; terminal: boolean;
}
export async function coalesceObservations(jobs: JobManager, pids: number[], budget = MAX_AUTO_BYTES * 4, redactExtra: string[] = []): Promise<{ obs: string | null; views: JobView[] }> {
  const parts: string[] = [];
  const views: JobView[] = [];
  let used = 0;
  for (const pid of pids) {
    const per = Math.min(MAX_AUTO_BYTES, budget - used);
    if (per <= 0) break;
    try {
      const s = await jobs.ingest(pid, per);
      if (s.alreadyReported) continue;
      if (!s.bytes && !s.terminal) continue; // quiet running job: no chatter
      used += Buffer.byteLength(s.bytes);
      parts.push(`[job pid=${pid} state=${s.state}${s.exitCode !== null ? ` exit=${s.exitCode}` : ""}]${s.bytes ? "\n" + redactSecrets(s.bytes, redactExtra) : " (no new output)"}${s.omitted ? `\n[omitted ${s.omitted} bytes; log ${s.logPath}]` : ""}`);
      views.push({ pid, op: "execute", state: s.state, exitCode: s.exitCode, bytes: s.bytes, omitted: s.omitted, logPath: s.logPath, terminal: s.terminal });
    } catch (e) { parts.push(`[job pid=${pid} error: ${(e as Error).message}]`); }
  }
  return { obs: parts.length ? parts.join("\n\n") : null, views };
}

/** One tool-result message per provider call ID, preserving assistant tool-call pairing. */
export function toolResultsToMsgs(results: { id: string; ok: boolean; output: string }[]): ChatMsg[] {
  return results.map((r) => ({
    role: "tool", tool_call_id: r.id,
    content: `[${r.id}] ${r.ok ? "ok" : "error"}: ${r.output}`,
  }));
}

