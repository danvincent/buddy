import { writeFile, rename, chmod } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { redactSecrets, agentMode, type AgentId } from "./config.js";

export enum AgentState {
  Idle = "idle",
  Working = "working",
  Blocked = "blocked",
  Error = "error",
  Done = "done",
}

export type Mode = "plan" | "do";
export type BlockKind = "question" | "auth" | "permission";

const VALID_KINDS = new Set<string>(["question", "auth", "permission"]);

/**
 * Fixed vocabulary of messages Buddy may publish. Only these exact strings are
 * ever emitted as `msg`; arbitrary dynamic text (prompts, model output, job
 * logs, file paths) is replaced by a generic fallback. This keeps the terminal
 * and status file free of user content by construction.
 */
export const STATUS_MSG = {
  planReady: "plan ready — awaiting your direction",
  awaitingAuth: "handoff blocked — no implementation started",
  working: "working",
  providerFailure: "provider failure — turn could not complete",
  turnFailed: "turn failed",
  approvalWaiting: "awaiting approval to switch to apply",
  handoffBlocked: "handoff blocked — no implementation started",
} as const;
const SAFE_MSGS = new Set<string>(Object.values(STATUS_MSG));
export const MAX_MSG = 240;
export const MAX_TITLE = 120;

export interface ReportExtras {
  kind?: string;
  msg?: string;
  mode?: Mode;
  /** New agent identity; when present it also sets the compatibility `mode`. */
  agent?: AgentId;
  change?: string | null;
  pids?: number[];
  // Accepted but always ignored: titles are derived from mode + change only,
  // so prompt or model text passed here can never reach the pane or the file.
  title?: string;
}

export interface StatusRecord {
  state: AgentState;
  ts: string;
  mode: Mode;
  /** New agent identity (explore|propose|update|apply); legacy consumers use `mode`. */
  agent?: AgentId;
  change: string | null;
  pids: number[];
  kind?: string;
  msg?: string;
}

export type Sink = (text: string) => void;

function sanitize(value: string, max: number): string {
  return redactSecrets(value).slice(0, max);
}

/** Build the OSC 0 pane title from the current mode and selected change. */
export function buildTitle(mode: Mode, change?: string | null): string {
  const suffix = change ? ` change=${change}` : "";
  return sanitize(`buddy (${mode})${suffix}`, MAX_TITLE);
}

/** Render the raw OSC 7501 status sequence (no gating — callers own the sink). */
export function renderStatus(state: AgentState, kind?: string, msg?: string): string {
  let payload = `state=${state}:app=buddy`;
  if (kind) payload += `:kind=${kind}`;
  if (msg) payload += `:msg=${msg}`;
  return `\x1b]7501;${payload}\x07`;
}

/** Render the raw OSC 0 title sequence. */
export function renderTitle(title: string): string {
  return `\x1b]0;${title}\x07`;
}

export interface ReporterOpts {
  sink: Sink;
  home: string;
  enabled?: boolean;
  pids?: () => number[];
}

/**
 * Owns the current agent lifecycle state. Renders OSC 7501 (plus OSC 0 on a
 * mode/change change) to an injected sink and mirrors the last record into an
 * atomically-written, private status.json. The TTY gate lives at the injection
 * point, not here; `enabled` reflects the `status.report` config toggle.
 */
export class StatusReporter {
  private lastStatus: string | null = null;
  private lastTitle: string | null = null;
  private current: StatusRecord;
  private enabled: boolean;
  private pids: () => number[];
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private o: ReporterOpts) {
    this.enabled = o.enabled ?? true;
    this.pids = o.pids ?? (() => []);
    this.current = { state: AgentState.Idle, ts: new Date().toISOString(), mode: "plan", change: null, pids: [] };
  }

  setEnabled(enabled: boolean): void { this.enabled = enabled; }

  /** Emit a state transition. Dedupes identical consecutive records. */
  report(state: AgentState, extras: ReportExtras = {}): void {
    if (!this.enabled) return;

    // An explicit agent also sets the compatibility mode (apply -> do, others -> plan).
    const mode: Mode = extras.agent ? agentMode(extras.agent) : (extras.mode ?? this.current.mode);
    const agent: AgentId | undefined = extras.agent ?? this.current.agent;
    const change = extras.change !== undefined ? extras.change : this.current.change;
    const kind = extras.kind && VALID_KINDS.has(extras.kind) ? extras.kind : undefined;
    // Only the fixed vocabulary is published as msg. Any other value (e.g. a
    // prompt string passed by a caller) collapses to a bounded, generic message.
    const msg = extras.msg !== undefined
      ? (SAFE_MSGS.has(extras.msg) ? sanitize(extras.msg, MAX_MSG) : STATUS_MSG.turnFailed)
      : undefined;
    // Titles are always derived from safe metadata (mode + change). The `title`
    // extra exists only so callers can pass it without a type error; it is
    // never used, so arbitrary text can never leak into the pane.
    const title = buildTitle(mode, change);
    const pids = extras.pids ?? this.pids();

    const statusText = renderStatus(state, kind, msg);
    const titleText = renderTitle(title);
    const statusChanged = statusText !== this.lastStatus;
    const titleChanged = titleText !== this.lastTitle;

    if (statusChanged) { this.o.sink(statusText); this.lastStatus = statusText; }
    if (titleChanged) { this.o.sink(titleText); this.lastTitle = titleText; }

    // Mirror the last published record, including context-only updates.
    if (statusChanged || titleChanged) {
      const record: StatusRecord = {
        state, ts: new Date().toISOString(), mode,
        ...(agent ? { agent } : {}),
        change: change ?? null, pids: [...pids],
        ...(kind ? { kind } : {}),
        ...(msg !== undefined ? { msg } : {}),
      };
      this.current = record;
      this.writeChain = this.writeChain.then(() => this.writeFile(record));
    }
  }

  /** Update only the title/context (e.g. a mode switch) without changing state. */
  updateContext(extras: ReportExtras): void {
    this.report(this.current.state, extras);
  }

  /** Current published record (useful for tests and observers in-process). */
  snapshot(): StatusRecord { return { ...this.current, pids: [...this.current.pids] }; }

  /** Await all pending status-file writes (used by tests and clean shutdown). */
  async flush(): Promise<void> { await this.writeChain; }

  private async writeFile(record: StatusRecord): Promise<void> {
    const path = join(this.o.home, "status.json");
    const tmp = join(this.o.home, `status.json.tmp.${process.pid}.${randomUUID()}`);
    try {
      await writeFile(tmp, JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
      await chmod(tmp, 0o600).catch(() => {});
      await rename(tmp, path);
    } catch {
      try { await rename(tmp, path); } catch { /* best effort; never throw into the REPL */ }
    }
  }
}
