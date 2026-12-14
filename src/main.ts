#!/usr/bin/env bun
import { agentConfig, buddyHome, ensureHome, loadAuth, loadConfig, saveAuth, type BuddyConfig, type PromptStyle } from "./config.js";
import { renderPrompt } from "./prompt.js";
import { pollDeviceToken, startDeviceFlow } from "./providers.js";
import { Repl } from "./repl.js";
import { supportsColor } from "./display.js";
import { AgentState, StatusReporter, type Sink } from "./status.js";
import { homedir } from "node:os";

export async function maskedPrompt(q: string): Promise<string> {
  process.stdout.write(q);
  return new Promise((res) => {
    let s = "";
    const stdin = process.stdin;
    stdin.setRawMode?.(true); stdin.resume(); stdin.setEncoding("utf8");
    const on = (ch: string) => {
      if (ch === "\n" || ch === "\r") { stdin.setRawMode?.(false); stdin.pause(); stdin.removeListener("data", on); process.stdout.write("\n"); res(s); }
      else if (ch === "\u0003") { stdin.setRawMode?.(false); stdin.pause(); stdin.removeListener("data", on); process.stdout.write("\n"); process.exit(130); }
      else if (ch === "\u007f") { s = s.slice(0, -1); }
      else { s += ch; }
    };
    stdin.on("data", on);
  });
}

/**
 * Build the terminal sink for status reporting. Writes OSC bytes only when the
 * stream is a TTY and reporting is enabled; callers can pass an in-memory sink
 * via `write` in tests. The TTY gate lives here at the injection point, not in
 * StatusReporter, so piped output and log files stay free of escape sequences.
 */
export function makeStatusSink(stream: { isTTY?: boolean; write: (s: string) => void }, enabled: boolean, write: (s: string) => void = (t) => stream.write(t)): Sink {
  return (text: string) => { if (stream.isTTY && enabled) write(text); };
}

/**
 * Single source of prompt bytes: derived only from safe REPL/status metadata,
 * never echoed through repl.onOutput or model history. Exported so tests can
 * verify a mode/change switch updates the styled prompt and that piped runs
 * stay byte-identical to the plain prompt.
 */
export function promptFromRepl(o: {
  repl: Repl;
  reporter: StatusReporter;
  style: PromptStyle;
  cwd: string;
  home: string;
  color: boolean;
  /** Resolves the active pair from this config (single composition boundary). */
  config?: BuddyConfig;
  /** Explicit resolved pair; when absent, derived from `config` + active agent. */
  model?: { provider: string; model: string };
}): string {
  const active = o.config ? agentConfig(o.config, o.repl.agent) : null;
  const model = o.model ?? (active ? { provider: active.provider, model: active.model } : undefined);
  return renderPrompt({
    style: o.style,
    mode: o.repl.mode,
    agent: o.repl.agent,
    selectedChange: o.repl.selectedChange,
    model,
    cwd: o.cwd,
    home: o.home,
    jobCount: o.repl.jobs.livePids().length,
    state: o.reporter.snapshot().state,
    color: o.color,
  });
}

async function doLogin(home: string, which: string) {
  const auth = await loadAuth(home);
  if (which === "copilot") {
    const device = await startDeviceFlow(fetch);
    console.log(`Open ${device.verification_uri} and enter code ${device.user_code}`);
    const token = await pollDeviceToken(fetch, device);
    await saveAuth(home, { ...auth, copilot: { token } });
    console.log("copilot login saved");
  } else if (which === "zen" || which === "go") {
    const key = await maskedPrompt(`${which} API key: `);
    if (!key) throw new Error("empty key");
    await saveAuth(home, { ...auth, [which]: { apiKey: key } });
    console.log(`${which} key saved`);
  } else throw new Error("usage: /login copilot|zen|go");
}

async function main() {
  if (process.platform !== "linux") console.warn("warning: buddy targets Linux; continuing anyway");
  const home = buddyHome();
  // Built-in prompts are regenerated on every start; an explicit per-agent
  // opt-out is preserved and reported here (never through model history).
  await ensureHome(home, (notice) => console.log(notice));
  const config = await loadConfig(home);
  const auth = await loadAuth(home);
  const reportEnabled = config.status?.report ?? true;
  const replHolder: { current?: import("./repl.js").Repl } = {};
  const reporter: StatusReporter = new StatusReporter({ sink: makeStatusSink(process.stdout, reportEnabled), home, enabled: reportEnabled, pids: (): number[] => replHolder.current?.jobs.livePids() ?? [] });
  // Optional target dir: `buddy [dir]` runs the session with that working directory.
  const dirArg = process.argv.slice(2).find((a) => !a.startsWith("-"));
  const cwd = dirArg ? require("node:path").resolve(dirArg) : process.cwd();
  if (dirArg && !require("node:fs").existsSync(cwd)) { console.error(`no such directory: ${dirArg}`); process.exit(2); }
  const repl: Repl = new Repl({ home, config, auth, cwd, onOutput: (t) => process.stdout.write(t), color: supportsColor(), reporter });
  replHolder.current = repl;
  await repl.refreshPrefix();
  reporter.report(AgentState.Idle, { mode: repl.mode, change: repl.selectedChange, pids: repl.jobs.livePids() }); // startup status

  const promptStyle = config.prompt?.style ?? "plain";
  const color = supportsColor();
  const homeDir = homedir();
  const prompt = (): string => promptFromRepl({ repl, reporter, style: promptStyle, cwd, home: homeDir, color, config });

  console.log("buddy repl — propose agent. /explore, /propose, /update [change], /apply <change> (/plan, /do aliases), /login <copilot|zen|go>, /exit");
  const rl = require("node:readline").createInterface({ input: process.stdin, output: process.stdout, prompt: prompt() });
  let activeTurn: AbortController | null = null;
  const sig = () => {
    repl.pendingSwitch = null;
    if (activeTurn) { activeTurn.abort(new Error("Interrupted")); return; }
    reporter.report(AgentState.Done);
    reporter.flush().finally(() => repl.jobs.shutdownAll().finally(() => process.exit(130)));
  };
  rl.on("SIGINT", sig);
  process.on("SIGINT", sig);
  rl.prompt();
  for await (const line of rl) {
    const t = line.trim();
    // A pending switch consumes the next line as an explicit yes/no answer.
    // EOF and SIGINT (handled below) never approve; commands cancel the proposal.
    if (repl.pendingSwitch) {
      if (!t) { rl.setPrompt(prompt()); rl.prompt(); continue; }
      activeTurn = new AbortController();
      try {
        const out = await repl.handleApproval(t, activeTurn.signal);
        if (out) { console.log(out); if (!out.endsWith("\n")) process.stdout.write("\n"); }
      } catch (e) { console.error(`switch failed: ${(e as Error).message}`); }
      finally { activeTurn = null; }
      rl.setPrompt(prompt()); rl.prompt(); continue;
    }
    if (!t) { rl.prompt(); continue; }
    if (t.startsWith("/login")) {
      try { await doLogin(home, t.split(/\s+/)[1] ?? ""); } catch (e) { console.error(`login failed: ${(e as Error).message}`); }
      rl.setPrompt(prompt()); rl.prompt(); continue;
    }
    const cmd = await repl.handleCommand(t).catch((e: unknown) => `error: ${(e as Error).message}`);
    if (cmd === "__exit__") { rl.close(); break; }
    if (cmd !== null) { console.log(cmd); rl.setPrompt(prompt()); rl.prompt(); continue; }
    activeTurn = new AbortController();
    try {
      // Prose and support blocks are already on screen via repl's emitter.
      await repl.turn(t, activeTurn.signal);
    } catch (e) { console.error(`error: ${(e as Error).message}`); }
    finally { activeTurn = null; }
    // Exactly one blank line between the last output block and the prompt.
    repl.screen.separate();
    rl.setPrompt(prompt()); rl.prompt();
  }
  repl.pendingSwitch = null; // EOF never approves a pending proposal
  await repl.jobs.shutdownAll();
}

if (import.meta.main) main().catch((e) => { console.error(e.message); process.exit(1); });
