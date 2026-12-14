import { JobManager } from "./jobs.js";
import { coalesceObservations, compactHistory, dispatchBatch, estimateMessages, estimateTokens, preflightCheck, toolResultsToMsgs } from "./conversation.js";
import { classifyBash, formatJobBlock, formatMetrics, formatTokenLine, formatToolLine, LoadingSpinner, paint, renderMarkdown, ScreenWriter } from "./display.js";
import { applyHandoff, formatRoster, listChanges, runOpenspec, parseChangeList } from "./openspec.js";
import { checkGuidanceConflicts, discoverSkills, findRepoRoot, loadAgentsChain, skillIndexText } from "./guidance.js";
import {
  agentConfig, agentMode, AGENTS, detectPromptConflicts, loadAgentPrompt, loadSystemPrompt,
  opencodeKey, unslothKey, type AgentId, type AuthStore, type BuddyConfig,
} from "./config.js";
import {
  bearerHeaders, chatOpenAICompatible, COPILOT_CHAT_URL, GO_DEFAULT_BASE, UNSLOTH_DEFAULT_BASE,
  ZEN_DEFAULT_BASE, zenGoHeaders, validateSwitchArgs, type ChatMsg, type Fetch, type ToolCall,
} from "./providers.js";
import { randomUUID } from "node:crypto";
import { AgentState, STATUS_MSG, StatusReporter, type ReportExtras } from "./status.js";

/** External compatibility label. `plan` covers Explore/Propose/Update; `do` covers Apply. */
export type Mode = "plan" | "do";
export const MAX_AGENT_TURNS = 100;
export const MAX_STALLED_ROUNDS = 3;

export interface ReplOpts {
  home: string; config: BuddyConfig; auth: AuthStore;
  cwd?: string; fetch?: Fetch;
  zenBase?: string; goBase?: string;
  onOutput?: (text: string) => void;
  reporter?: StatusReporter;
  color?: boolean;
}

/** In-memory pending switch proposal. Bound to target, change, root/store and source agent. */
export interface PendingSwitch {
  change: string;
  from: AgentId;
  root: string | null;
  store: string | null;
  callId: string;
}

const AGENT_LABEL: Record<AgentId, string> = {
  explore: "explore", propose: "propose", update: "update", apply: "apply",
};

export class Repl {
  agent: AgentId = "propose";
  /** Compatibility alias used by prompt/status/observers. */
  mode: Mode = "plan";
  selectedChange: string | null = null;
  /** Legacy compatibility flag: true only under explicit /do or /apply. */
  userAuthorizedDo = false;
  /** The single pending, target-bound proposal (memory only). */
  pendingSwitch: PendingSwitch | null = null;
  jobs: JobManager;
  private history: ChatMsg[] = [];
  private prefix = "";
  private prefixKey = "";
  cwd: string;
  private get useColor(): boolean { return this.o.color ?? false; }
  /** Shared screen-output emitter; main.ts uses it to separate the post-turn prompt. */
  readonly screen = new ScreenWriter((text) => this.o.onOutput?.(text));
  private readonly spinner = new LoadingSpinner((text) => this.o.onOutput?.(text));
  private get minimal(): boolean { return this.o.config.display?.mode === "minimal"; }

  constructor(private o: ReplOpts) {
    const { join } = require("node:path") as typeof import("node:path");
    this.cwd = o.cwd ?? process.cwd();
    this.jobs = new JobManager(join(o.home, "logs", `session-${Date.now()}`), this.cwd);
  }

  private statusCtx(): ReportExtras {
    return { mode: this.mode, agent: this.agent, change: this.selectedChange, pids: this.jobs.livePids() };
  }
  private reportState(state: AgentState, extras: ReportExtras = {}): void {
    this.o.reporter?.report(state, { ...this.statusCtx(), ...extras });
  }
  private reportContext(): void {
    this.o.reporter?.updateContext(this.statusCtx());
  }

  /** Compose one stable shared prefix with only the selected agent's prompt. */
  async refreshPrefix(): Promise<string> {
    const shared = await loadSystemPrompt(this.o.home);
    const agentPrompt = await loadAgentPrompt(this.o.home, this.agent);
    // If legacy customized guidance conflicts with controlling rules, the new
    // controlling rules win (agent prompt is authoritative); surface the notice.
    const conflict = detectPromptConflicts(agentPrompt) || detectPromptConflicts(shared);
    const repoRoot = findRepoRoot(this.cwd);
    const chain = await loadAgentsChain(repoRoot, this.cwd).catch(() => []);
    const bodies = chain.map((g) => `[${g.path}]\n${g.content}`);
    for (const g of chain) {
      const c = checkGuidanceConflicts(g.content);
      if (c) bodies.push(`[harness notice] ${g.path}: ${c}`);
    }
    if (conflict) bodies.push("[harness notice] customized legacy guidance conflicts with controlling authorization rules; controlling rules win");
    const { skills } = discoverSkills(repoRoot, this.o.home);
    const { buildPrefix } = await import("./conversation.js");
    const key = [this.agent, shared, agentPrompt, conflict ? "c" : "", ...chain.map((g) => g.fingerprint), skills.map((s) => s.path).join(",")].join("|");
    if (key !== this.prefixKey) {
      this.prefix = buildPrefix(`${shared}\n\n---\n\n${agentPrompt}`, bodies, skillIndexText(skills));
      this.prefixKey = key;
    }
    return this.prefix;
  }

  /** Inject fresh CLI-backed change context (roster + selected status). */
  private injectRoster(): void {
    const res = listChanges(this.cwd);
    if ("error" in res) {
      this.history.push({ role: "user", content: `[openspec]\n${res.error}; continuing without change context.` });
      return;
    }
    let text = formatRoster(res);
    if (this.selectedChange) {
      const found = res.changes.find((c) => c.name === this.selectedChange);
      text += found
        ? `\nSelected: ${found.name} (${found.completedTasks}/${found.totalTasks} tasks)`
        : `\nSelected: ${this.selectedChange} (not found in roster)`;
    }
    this.history.push({ role: "user", content: `[openspec]\n${text}` });
  }

  /** Resolve store id from status output, when store-backed. */
  private resolveStore(change: string): string | null {
    const r = runOpenspec(["status", "--change", change, "--json"], this.cwd);
    if (!r.ok) return null;
    try {
      const j = JSON.parse(r.out) as any;
      const store = j?.store ?? j?.storeId ?? j?.selectedStore ?? (typeof j?.store?.id === "string" ? j.store.id : null);
      return typeof store === "string" ? store : null;
    } catch { return null; }
  }

  /** Bind a pending switch to change + root/store + source agent, in memory only. */
  private bindPending(change: string, from: AgentId, callId: string): PendingSwitch | null {
    const list = listChanges(this.cwd);
    if ("error" in list || !list.root) return null;
    if (list.changes.length && !list.changes.some((c) => c.name === change)) return null;
    return { change, from, root: list.root, store: this.resolveStore(change), callId };
  }

  private pendingPrompt(): string {
    const p = this.pendingSwitch!;
    return `switch to apply for change "${p.change}"? (yes/approved/no)`;
  }

  /** Handle the explicit yes/no response to a pending proposal. */
  async handleApproval(answer: string, signal?: AbortSignal): Promise<string | null> {
    if (!this.pendingSwitch) return null;
    const p = this.pendingSwitch;
    const a = answer.trim().toLowerCase();
    if (a !== "yes" && a !== "y" && a !== "approved") {
      this.pendingSwitch = null;
      this.reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.turnFailed });
      return `switch cancelled; staying in ${AGENT_LABEL[this.agent]}; no implementation started`;
    }
    // Explicit yes — revalidate before any agent change or code edit.
    const check = await this.revalidate(p);
    if (!check.ok) {
      this.pendingSwitch = null;
      this.reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.handoffBlocked });
      return `handoff blocked: ${check.reason}; no implementation started`;
    }
    this.pendingSwitch = null;
    // Fresh, bounded handoff context: target change + approved intent only.
    this.agent = "apply";
    this.mode = "do";
    this.userAuthorizedDo = true;
    this.history = [];
    await this.refreshPrefix();
    this.injectRoster();
    this.history.push({ role: "user", content: check.handoff.text });
    this.reportContext();
    // Start Apply automatically; no second user instruction required.
    return await this.turn("Implement the approved change: " + p.change + ". " + check.intent, signal);
  }

  /** Re-resolve CLI context after approval; fail closed on any mismatch/blocker. */
  private async revalidate(p: PendingSwitch): Promise<{ ok: true; handoff: { text: string }; intent: string } | { ok: false; reason: string }> {
    if (this.jobs.livePids().length) return { ok: false, reason: "active jobs still running" };
    const list = listChanges(this.cwd);
    if ("error" in list) return { ok: false, reason: list.error };
    if (!list.root || list.root !== p.root) return { ok: false, reason: "OpenSpec root changed" };
    const store = this.resolveStore(p.change);
    if (store !== p.store) return { ok: false, reason: "OpenSpec store changed" };
    if (!list.changes.some((c) => c.name === p.change)) return { ok: false, reason: "change no longer exists" };
    const handoff = applyHandoff(p.change, this.cwd);
    if ("error" in handoff) return { ok: false, reason: handoff.error };
    if (!handoff.ready) return { ok: false, reason: "apply state blocked" };
    // Verify fresh instructions are still ready via CLI status too.
    const status = runOpenspec(["status", "--change", p.change, "--json"], this.cwd);
    if (!status.ok) return { ok: false, reason: status.message };
    try {
      const j = JSON.parse(status.out) as any;
      if (j?.state === "blocked" || j?.blocked) return { ok: false, reason: "status reports blocked" };
    } catch { return { ok: false, reason: "unreadable status output" }; }
    return { ok: true, handoff, intent: "Follow the approved change's apply instructions and context files only." };
  }

  /** Select an agent with fresh context and an active-job guard. */
  private async selectAgent(agent: AgentId, change?: string | null): Promise<string> {
    if (this.jobs.livePids().length) return "active jobs running; cancel or wait before switching agents";
    if (change) this.selectedChange = change;
    this.agent = agent;
    this.mode = agentMode(agent);
    this.userAuthorizedDo = agent === "apply";
    this.pendingSwitch = null;
    this.history = [];
    await this.refreshPrefix();
    this.injectRoster();
    if (agent === "apply") {
      if (!this.selectedChange) {
        const res = listChanges(this.cwd);
        if (!("error" in res) && res.changes.length) return `which change to apply?\n${formatRoster(res)}`;
        return "usage: /apply <change>";
      }
      const handoff = applyHandoff(this.selectedChange, this.cwd);
      if ("error" in handoff) {
        this.history.push({ role: "user", content: `[openspec]\n${handoff.error}; read the change's context files via bash before implementing.` });
      } else {
        if (!handoff.ready) {
          // /apply is already the explicit authorization: report the blocker,
          // never "awaiting authorization".
          this.reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.awaitingAuth });
          return `apply blocked for ${this.selectedChange}; no implementation started`;
        }
        this.history.push({ role: "user", content: handoff.text });
      }
      this.reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.awaitingAuth });
    }
    this.reportContext();
    return `mode=${this.mode} agent=${AGENT_LABEL[agent]} change=${this.selectedChange ?? "(none)"}`;
  }

  /** User-only commands. Model output can never set userAuthorizedDo or approve a switch. */
  async handleCommand(line: string): Promise<string | null> {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    if (cmd === "/exit") {
      this.pendingSwitch = null;
      this.reportState(AgentState.Done);
      await this.jobs.shutdownAll();
      return "__exit__";
    }
    if (cmd === "/explore" || cmd === "/propose" || cmd === "/update") {
      const agent = cmd.slice(1) as AgentId;
      return await this.selectAgent(agent, rest[0] ?? null);
    }
    if (cmd === "/plan") return await this.selectAgent("propose", rest[0] ?? null);
    if (cmd === "/apply" || cmd === "/do") {
      const change = rest[0] ?? this.selectedChange;
      if (!change) {
        const res = listChanges(this.cwd);
        if ("error" in res) return `usage: ${cmd} <change> (${res.error})`;
        if (!res.changes.length) return `usage: ${cmd} <change> (no OpenSpec changes here)`;
        return `which change to apply?\n${formatRoster(res)}`;
      }
      const known = listChanges(this.cwd);
      if (!("error" in known) && known.root && !known.changes.some((c) => c.name === change))
        return `unknown change "${change}".\n${formatRoster(known)}`;
      await this.selectAgent("apply", change);
      return `mode=do change=${change} (explicit user authorization recorded)`;
    }
    if (cmd === "/login") {
      this.reportState(AgentState.Idle);
      return "use /login copilot|zen|go — credentials are read via masked prompt, never echoed";
    }
    return null;
  }

  /** Known secret values, used to redact model-visible job output. Logs keep full bytes. */
  private secretExtras(): string[] {
    const out = new Set<string>();
    for (const s of [this.o.auth.copilot?.token, opencodeKey(this.o.auth, "zen"), opencodeKey(this.o.auth, "go"), unslothKey(this.o.auth)]) if (s) out.add(s);
    return [...out];
  }

  private providerCall(messages: ChatMsg[], signal?: AbortSignal) {
    const m = agentConfig(this.o.config, this.agent);
    const fetchImpl = this.o.fetch ?? fetch;
    if (m.provider === "copilot") {
      const tok = this.o.auth.copilot?.token;
      if (!tok) throw new Error("copilot not logged in; run /login copilot");
      return chatOpenAICompatible({ fetch: fetchImpl, url: COPILOT_CHAT_URL, headers: { authorization: `Bearer ${tok}` }, model: m.model, messages, signal });
    }
    if (m.provider === "local") {
      const key = unslothKey(this.o.auth);
      if (!key) throw new Error("local provider needs UNSLOTH_API_KEY or stored unsloth key");
      const base = (m.baseUrl ?? UNSLOTH_DEFAULT_BASE).replace(/\/$/, "");
      return chatOpenAICompatible({ fetch: fetchImpl, url: `${base}/chat/completions`, headers: bearerHeaders(key), model: m.model, messages, signal });
    }
    const key = opencodeKey(this.o.auth, m.provider === "opencode-zen" ? "zen" : "go");
    if (!key) throw new Error(`${m.provider} not logged in; set OPENCODE_API_KEY or run /login ${m.provider === "opencode-zen" ? "zen" : "go"}`);
    const base = m.provider === "opencode-zen" ? (this.o.zenBase ?? ZEN_DEFAULT_BASE) : (this.o.goBase ?? GO_DEFAULT_BASE);
    const headers = zenGoHeaders(key);
    if (m.provider === "opencode-go") headers["x-opencode-session"] = randomUUID();
    return chatOpenAICompatible({ fetch: fetchImpl, url: `${base}/chat/completions`, headers, model: m.model, messages, signal });
  }

  private finishTurn(text: string, ok: boolean): string {
    if (!ok) this.reportState(AgentState.Error, { msg: STATUS_MSG.turnFailed });
    else if (this.mode === "plan") this.reportState(AgentState.Blocked, { kind: "question", msg: STATUS_MSG.planReady });
    else this.reportState(AgentState.Idle);
    return text;
  }

  /** Add assistant tool-call messages + one matching result per provider call ID. */
  private addToolExchange(calls: ToolCall[], results: { id: string; ok: boolean; output: string }[]): void {
    this.history.push({
      role: "assistant", content: "",
      tool_calls: calls.map((c) => ({ id: c.id, name: c.name, arguments: c.arguments })),
    } as ChatMsg);
    this.history.push(...toolResultsToMsgs(results));
  }

  /** Process one completed tool-call batch. Returns true if a switch paused the loop. */
  private async dispatch(calls: ToolCall[]): Promise<{ paused: boolean; results: { id: string; ok: boolean; output: string }[] }> {
    const switchCalls = calls.filter((c) => c.name === "switch");
    const bashCalls = calls.filter((c) => c.name === "bash");
    const results: { id: string; ok: boolean; output: string }[] = [];
    let switchProposal: { id: string; change: string } | null = null;

    // Validate and record every call with its own ID.
    for (const c of calls) {
      if (c.name === "bash") continue; // handled below
      if (c.name === "switch") {
        const v = validateSwitchArgs(c.arguments);
        const allowed = this.agent === "propose" || this.agent === "update";
        if (!allowed) results.push({ id: c.id, ok: false, output: "tool error: switch is only available to Propose and Update" });
        else if (!v.ok) results.push({ id: c.id, ok: false, output: `tool error: ${v.error}` });
        else if (switchProposal || this.pendingSwitch) results.push({ id: c.id, ok: false, output: "tool error: a switch proposal is already pending" });
        else {
          const bound = this.bindPending(v.change, this.agent, c.id);
          if (!bound) results.push({ id: c.id, ok: false, output: "tool error: could not bind switch to a valid change/root" });
          else { this.pendingSwitch = bound; switchProposal = { id: c.id, change: v.change }; results.push({ id: c.id, ok: true, output: `proposal recorded for ${v.change}; awaiting user approval` }); }
        }
      } else {
        results.push({ id: c.id, ok: false, output: `tool error: unknown tool ${c.name}` });
      }
    }
    // Keep provider order: bash results in their original positions.
    const bashResults = await dispatchBatch(this.jobs, bashCalls, this.cwd, this.secretExtras());
    const byId = new Map(bashResults.map((r) => [r.id, r]));
    const ordered = calls.map((c) => {
      if (c.name === "bash") return byId.get(c.id) ?? { id: c.id, ok: false, output: "tool error: no result" };
      return results.find((r) => r.id === c.id) ?? { id: c.id, ok: false, output: "tool error: no result" };
    });
    if (this.minimal) {
      for (const c of calls) {
        let label: string;
        let detail: string | undefined;
        if (c.name === "bash") {
          const a = c.arguments as { operation?: string; command?: string } | null;
          label = "bash " + classifyBash(a?.operation ?? "execute", a?.command);
          if (a?.operation === "execute") {
            const pid = ordered.find((x) => x.id === c.id)?.output.match(/pid=(\d+)/);
            if (pid) detail = `pid=${pid[1]}`;
          }
        } else label = c.name;
        this.screen.emit(paint(formatToolLine({ label, detail }), "command", this.useColor));
      }
    }
    this.addToolExchange(calls, ordered);
    if (switchProposal) {
      // Approval is shown only after owned jobs have delivered terminal events.
      return { paused: true, results: ordered };
    }
    return { paused: false, results: ordered };
  }

  private async nextJobObservation(signal?: AbortSignal): Promise<string | null> {
    for (;;) {
      if (signal?.aborted) throw signal.reason ?? new Error("interrupted");
      const revision = this.jobs.activityRevision;
      const pids = this.jobs.pendingPids();
      if (!pids.length) return null;
      const { obs, views } = await coalesceObservations(this.jobs, pids, undefined, this.secretExtras());
      if (obs) {
        this.history.push({ role: "user", content: `[jobs]\n${obs}` });
        const display = `[jobs] ${views.map((v) => formatJobBlock(v)).join(" · ")}`;
        if (!this.minimal) this.screen.emit(paint(display, "command", this.useColor));
        return display;
      }
      await this.jobs.waitForActivity(revision, signal);
      // Coalesce events that occur close together into a single observation.
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  /** One user turn: agentic loop with tool dispatch and approval pause. */
  async turn(userText: string, signal?: AbortSignal): Promise<string> {
    this.reportState(AgentState.Working);
    const prefix = await this.refreshPrefix();
    const maxTurns = this.o.config.maxAgentTurns ?? MAX_AGENT_TURNS;
    const maxTokens = agentConfig(this.o.config, this.agent).maxContextTokens;
    this.history.push({ role: "user", content: userText });
    let lastText = "";
    let stalled = 0;
    let prevCallsKey = "";
    try {
      for (let iter = 0; ; iter++) {
        let base: ChatMsg[] = [{ role: "system", content: prefix }, ...this.history];
        let pre = preflightCheck(base, { maxTokens });
        if (!pre.ok && (agentConfig(this.o.config, this.agent).autoCompact ?? true)) {
          for (let attempt = 0; !pre.ok && attempt < 3; attempt++) {
            const keep = Math.max(512, maxTokens - estimateTokens(prefix) - 2048 - 256);
            const c = compactHistory(this.history, keep, { change: this.selectedChange });
            if (c.compacted === 0) break;
            this.history = c.messages;
            this.screen.emit(paint(c.notice, "command", this.useColor));
            base = [{ role: "system", content: prefix }, ...this.history];
            pre = preflightCheck(base, { maxTokens });
          }
        }
        if (!pre.ok) return this.finishTurn(pre.message, false);
        let assistant = { text: "", toolCalls: [] as ToolCall[] };
        const t0 = Date.now();
        let usage: { inputTokens?: number; outputTokens?: number } | undefined;
        // Buffer the streamed answer: markdown can only be styled against the
        // complete text, so a transient loading indicator stands in until the
        // provider finishes and one rendered block is emitted.
        if (!this.minimal) this.spinner.start(this.useColor);
        try {
          for await (const ev of this.providerCall(base, signal)) {
            if (ev.done) { assistant = ev.done; usage = ev.done.usage; }
          }
        } finally { this.spinner.stop(); }
        if (!this.minimal && assistant.text) this.screen.emit(renderMarkdown(assistant.text, this.useColor));
        const elapsedMs = Date.now() - t0;
        if (process.env.BUDDY_DEBUG) {
          const m = agentConfig(this.o.config, this.agent);
          console.error(`[debug] iter=${iter} agent=${this.agent} provider=${m.provider} model=${m.model} text_len=${assistant.text.length} tool_calls=${assistant.toolCalls.length} history=${this.history.length}`);
        }
        const inTok = usage?.inputTokens ?? estimateMessages(base);
        const outTok = usage?.outputTokens ?? estimateTokens(assistant.text);
        const estimated = !usage?.inputTokens;
        if (this.minimal) {
          this.screen.emit(paint(formatTokenLine({ inTok, outTok, estimated }), "command", this.useColor));
        } else {
          this.screen.emit(paint(formatMetrics({ inTok, outTok, estimated, elapsedMs, activeJobs: this.jobs.livePids().length }), "command", this.useColor));
        }
        if (!assistant.toolCalls.length) {
          const attempted = /<tool_call/i.test(assistant.text);
          const final = attempted
            ? `${assistant.text}\n\n[harness: that looked like a tool call written as text, which never executes. Re-issue it as a structured bash tool call.]`
            : assistant.text;
          this.history.push({ role: "assistant", content: final });
          const observation = await this.nextJobObservation(signal);
          if (observation) {
            lastText += (lastText ? "\n\n" : "") + final + observation;
            continue;
          }
          return this.finishTurn((lastText ? lastText + "\n\n" : "") + final, true);
        }
        const { paused } = await this.dispatch(assistant.toolCalls);
        let observation = await this.nextJobObservation(signal);
        lastText += (lastText ? "\n\n" : "") + assistant.text + (observation ?? "");
        if (paused) {
          while (this.jobs.pendingPids().length) {
            const next = await this.nextJobObservation(signal);
            if (!next) break;
            observation = next;
            lastText += next;
          }
          this.reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.approvalWaiting });
          this.screen.emit(paint(`[switch proposal] ${this.pendingPrompt()}`, "command", this.useColor));
          return lastText + `\n\n[switch proposal] ${this.pendingPrompt()}`;
        }
        const key = JSON.stringify(assistant.toolCalls.map((c) => [c.name, c.arguments]));
        if (key === prevCallsKey && !observation) stalled++;
        else { stalled = 0; prevCallsKey = key; }
        if (stalled >= MAX_STALLED_ROUNDS) {
          const note = `[harness: stopping — ${MAX_STALLED_ROUNDS} rounds with no new output; re-ask to continue]`;
          this.screen.emit(paint(note, "command", this.useColor));
          return this.finishTurn(lastText + note, false);
        }
        if (iter + 1 >= maxTurns) {
          const note = `[harness: stopped after ${maxTurns} tool rounds; re-ask to continue]`;
          this.screen.emit(paint(note, "command", this.useColor));
          return this.finishTurn(lastText + note, false);
        }
      }
    } catch (e) {
      if (signal?.aborted) {
        this.pendingSwitch = null;
        await this.jobs.shutdownAll();
        for (;;) {
          const before = this.jobs.pendingPids();
          if (!before.length) break;
          const { obs, views } = await coalesceObservations(this.jobs, before, undefined, this.secretExtras());
          if (obs) {
            this.history.push({ role: "user", content: `[jobs]\n${obs}` });
            this.screen.emit(paint(`[jobs] ${views.map((v) => formatJobBlock(v)).join(" · ")}`, "command", this.useColor));
          }
          if (this.jobs.pendingPids().length >= before.length) break;
        }
      }
      this.reportState(AgentState.Error, { msg: STATUS_MSG.turnFailed });
      throw e;
    }
  }
}
