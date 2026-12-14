import { spawn, type ChildProcess } from "node:child_process";
import { open, readFile } from "node:fs/promises";
import { existsSync, mkdirSync, watch } from "node:fs";
import { EventEmitter } from "node:events";
import { join, resolve } from "node:path";

export const MAX_AUTO_BYTES = 16 * 1024;
export type JobState = "running" | "exited" | "cancelled" | "failed";
export interface JobReceipt { pid: number; running: boolean; logPath: string; }
export interface JobStatus extends JobReceipt { state: JobState; exitCode: number | null; signal: string | null; }
export interface LogSlice { bytes: string; omitted: number; logPath: string; state: JobState; exitCode: number | null; signal: string | null; terminal: boolean; }

interface Job {
  pid: number; proc: ChildProcess; logPath: string;
  state: JobState; exitCode: number | null; signal: string | null;
  offset: number; terminalNotified: boolean; cancelRequested?: boolean; cancelPromise?: Promise<JobStatus>;
}

export interface BashArgs {
  operation: "execute" | "status" | "read" | "cancel";
  command?: string; cwd?: string; pid?: number; offset?: number; limit?: number;
}

export function validateBashArgs(tool: string, raw: unknown): { ok: true; args: BashArgs } | { ok: false; error: string } {
  if (tool !== "bash") return { ok: false, error: `unknown tool ${tool}; only "bash" exists` };
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "bash arguments must be an object" };
  const a = raw as Record<string, unknown>;
  const op = a.operation;
  if (op !== "execute" && op !== "status" && op !== "read" && op !== "cancel")
    return { ok: false, error: "operation must be execute|status|read|cancel" };
  if ((op === "status" || op === "cancel" || op === "read")) {
    if (!Number.isInteger(a.pid)) return { ok: false, error: `${op} requires integer pid` };
  }
  if (op === "execute") {
    if (typeof a.command !== "string" || !a.command) return { ok: false, error: "execute requires non-empty command" };
    if (a.cwd !== undefined && typeof a.cwd !== "string") return { ok: false, error: "cwd must be a string" };
  }
  for (const k of ["offset", "limit"] as const) {
    if (a[k] !== undefined && (!Number.isInteger(a[k]) || (a[k] as number) < 0))
      return { ok: false, error: `${k} must be a non-negative integer` };
  }
  return { ok: true, args: a as unknown as BashArgs };
}

export class JobManager {
  private jobs = new Map<number, Job>();
  private activity = new EventEmitter();
  private revision = 0;
  private notify(): void { this.revision++; this.activity.emit("change"); }
  get activityRevision(): number { return this.revision; }
  pendingPids(): number[] { return [...this.jobs.values()].filter((job) => !job.terminalNotified).map((job) => job.pid); }

  async waitForActivity(since: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason ?? new Error("interrupted");
    if (this.revision !== since) return;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        clearTimeout(timer);
        this.activity.off("change", changed);
        signal?.removeEventListener("abort", aborted);
        error ? reject(error) : resolve();
      };
      const changed = () => finish();
      const aborted = () => finish(signal?.reason ?? new Error("interrupted"));
      // Filesystem notifications can be missed; rescan locally without polling the provider.
      const timer = setTimeout(changed, 250);
      this.activity.once("change", changed);
      signal?.addEventListener("abort", aborted, { once: true });
      if (this.revision !== since) changed();
      else if (signal?.aborted) aborted();
    });
  }
  constructor(private logDir: string, private defaultCwd = process.cwd()) {
    mkdirSync(logDir, { recursive: true, mode: 0o700 });
  }
  get size() { return this.jobs.size; }

  execute(command: string, cwd?: string): JobReceipt {
    const dir = cwd ? resolve(this.defaultCwd, cwd) : this.defaultCwd;
    if (cwd && !existsSync(dir)) throw new Error(`cwd does not exist: ${cwd}`);
    const logPath = join(this.logDir, `${Date.now()}-${Math.floor(Math.random() * 1e6)}.log`);
    const fd = (() => { try { return (require("node:fs") as typeof import("node:fs")).openSync(logPath, "w", 0o600); } catch { throw new Error("cannot create job log"); } })();
    let proc: ChildProcess;
    try {
      const childEnv = { ...process.env };
      delete childEnv.OPENCODE_API_KEY;
      delete childEnv.UNSLOTH_API_KEY;
      // Own process group (detached) so cancel kills grandchildren too.
      proc = spawn("bash", ["-c", command], { cwd: dir, detached: true, stdio: ["ignore", fd, fd], env: childEnv });
    } catch (e) { try { (require("node:fs") as typeof import("node:fs")).closeSync(fd); } catch {} throw new Error(`spawn failed: ${(e as Error).message}`); }
    try { (require("node:fs") as typeof import("node:fs")).closeSync(fd); } catch {}
    if (!proc.pid) { proc.kill(); throw new Error("spawn failed: no pid"); }
    const job: Job = { pid: proc.pid, proc, logPath, state: "running", exitCode: null, signal: null, offset: 0, terminalNotified: false };
    let watcher: ReturnType<typeof watch> | undefined;
    try {
      watcher = watch(logPath, { persistent: false }, () => this.notify());
      watcher.on("error", () => { watcher?.close(); this.notify(); });
    } catch { /* Local fallback scan in waitForActivity covers unavailable file watches. */ }
    proc.on("exit", (code, sig) => {
      if (job.state === "running") { job.state = job.cancelRequested ? "cancelled" : "exited"; job.exitCode = code; job.signal = sig?.toString() ?? null; }
      this.notify();
    });
    proc.on("close", () => { watcher?.close(); this.notify(); });
    proc.on("error", () => { if (job.state === "running") { job.state = "failed"; } this.notify(); });
    proc.unref?.();
    this.jobs.set(job.pid, job);
    return { pid: job.pid, running: true, logPath };
  }

  status(pid: number): JobStatus {
    const j = this.jobs.get(pid);
    if (!j) return { pid, running: false, logPath: "", state: "failed", exitCode: null, signal: null };
    return { pid, running: j.state === "running", logPath: j.logPath, state: j.state, exitCode: j.exitCode, signal: j.signal };
  }

  // UTF-8 safe slice from byte offset; advances across omitted bytes on auto-ingest.
  async read(pid: number, offset?: number, limit = MAX_AUTO_BYTES): Promise<LogSlice & { consumedBytes: number }> {
    const j = this.jobs.get(pid);
    if (!j) throw new Error(`unknown job pid ${pid}`);
    const from = offset ?? j.offset;
    // Snapshot state before reading: an exit during I/O must be reported on the next scan.
    const state = j.state, exitCode = j.exitCode, signal = j.signal;
    const fh = await open(j.logPath, "r").catch(() => { throw new Error(`missing log for pid ${pid}`); });
    try {
      const st = await fh.stat();
      const end = Math.min(st.size, from + limit);
      const len = Math.max(0, end - from);
      const buf = Buffer.alloc(len);
      const bytesRead = len ? (await fh.read(buf, 0, len, from)).bytesRead : 0;
      let complete = bytesRead;
      if (state === "running" || from + bytesRead < st.size) {
        let lead = bytesRead - 1;
        while (lead >= 0 && (buf[lead] & 0xc0) === 0x80) lead--;
        if (lead >= 0) {
          const b = buf[lead];
          const expected = b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 1;
          if (bytesRead - lead < expected) complete = lead;
        }
      }
      return {
        bytes: buf.subarray(0, complete).toString("utf8"), consumedBytes: complete,
        omitted: Math.max(0, st.size - (from + bytesRead)), logPath: j.logPath,
        state, exitCode, signal, terminal: state !== "running",
      };
    } finally { await fh.close(); }
  }

  // Automatic ingestion: new bytes only, bounded; marks terminal once.
  async ingest(pid: number, budget = MAX_AUTO_BYTES): Promise<LogSlice & { alreadyReported: boolean }> {
    const j = this.jobs.get(pid);
    if (!j) throw new Error(`unknown job pid ${pid}`);
    if (j.terminalNotified) return { bytes: "", omitted: 0, logPath: j.logPath, state: j.state, exitCode: j.exitCode, signal: j.signal, terminal: true, alreadyReported: true };
    const s = await this.read(pid, j.offset, budget);
    j.offset += s.consumedBytes;
    if (s.terminal) j.terminalNotified = true;
    return { ...s, alreadyReported: false };
  }

  async cancel(pid: number): Promise<JobStatus> {
    const j = this.jobs.get(pid);
    if (!j) throw new Error(`unknown job pid ${pid}`);
    if (j.state !== "running") return this.status(pid);
    // A repeat cancel shares the in-flight attempt: the one-shot exit
    // listener below fires only once, so a second waiter must reuse it.
    if (j.cancelPromise) return j.cancelPromise;
    j.cancelRequested = true;
    j.cancelPromise = (async () => {
      const exited = new Promise<void>((resolve) => j.proc.once("exit", () => resolve()));
      try { process.kill(-pid, "SIGTERM"); } catch { j.proc.kill("SIGTERM"); }
      let timer: ReturnType<typeof setTimeout>;
      const done = await Promise.race([exited.then(() => true), new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), 2000); })]);
      clearTimeout(timer!);
      if (!done && j.state === "running") {
        try { process.kill(-pid, "SIGKILL"); } catch { j.proc.kill("SIGKILL"); }
        await exited;
      }
      return this.status(pid);
    })();
    return j.cancelPromise;
  }

  async shutdownAll(): Promise<void> {
    for (const pid of [...this.jobs.keys()]) {
      try { await this.cancel(pid); } catch {}
    }
  }

  livePids(): number[] {
    return [...this.jobs.values()].filter((j) => j.state === "running").map((j) => j.pid);
  }
}

export async function readLogRange(logPath: string, offset: number, limit: number): Promise<string> {
  const data = await readFile(logPath, "utf8").catch(() => "");
  return data.slice(offset, offset + limit);
}
