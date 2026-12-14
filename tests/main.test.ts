import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeStatusSink, maskedPrompt, promptFromRepl } from "../src/main.js";
import { ensureHome } from "../src/config.js";
import { AgentState, STATUS_MSG, StatusReporter, type Sink } from "../src/status.js";
import { Repl } from "../src/repl.js";
import { ScreenWriter } from "../src/display.js";

const ESC = "\x1b";
const BEL = "\x07";
const tmp = () => mkdtempSync(join(tmpdir(), "buddy-main-"));
function sink() {
  const chunks: string[] = [];
  return { chunks, write: ((t: string) => { chunks.push(t); }) as Sink };
}
const cfg = () => ({
  plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 },
  do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 },
});
function turnFetch(text: string) {
  const enc = new TextEncoder();
  return (async () => {
    const frames = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: text, tool_calls: [] } }] })}\n\n`,
      "data: [DONE]\n\n",
    ];
    return new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } }) as any, { status: 200 });
  }) as any;
}

describe("main wiring + TTY gating (5.1)", () => {
  test("non-TTY stream writes zero OSC bytes even when enabled", () => {
    const written: string[] = [];
    const fake = { isTTY: false, write: (s: string) => written.push(s) };
    const out = makeStatusSink(fake, true);
    out(`${ESC}]7501;state=working:app=buddy${BEL}`);
    out(`${ESC}]0;buddy (do)${BEL}`);
    expect(written).toEqual([]);
  });

  test("TTY stream writes OSC bytes when enabled", () => {
    const written: string[] = [];
    const fake = { isTTY: true, write: (s: string) => written.push(s) };
    const out = makeStatusSink(fake, true);
    const seq = `${ESC}]7501;state=working:app=buddy${BEL}`;
    out(seq);
    expect(written).toEqual([seq]);
  });

  test("in-memory write override is used instead of the stream", () => {
    const streamWritten: string[] = [];
    const injected: string[] = [];
    const fake = { isTTY: true, write: (s: string) => streamWritten.push(s) };
    const out = makeStatusSink(fake, true, (s) => injected.push(s));
    out("x");
    expect(injected).toEqual(["x"]);
    expect(streamWritten).toEqual([]);
  });
});

describe("disabled reporting (5.2)", () => {
  test("enabled=false reporter emits no sink output and writes no status file", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: false });
    r.report(AgentState.Working, { mode: "do", change: "add-auth" });
    r.report(AgentState.Blocked, { kind: "auth" });
    r.report(AgentState.Idle);
    await r.flush();
    expect(s.chunks).toEqual([]);
    expect(readdirSync(home).filter((f) => f.startsWith("status.json"))).toEqual([]);
  });

  test("disabled reporting keeps REPL behavior unchanged", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: false });
    const repl = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: tmp(), fetch: turnFetch("answer"), reporter: r });
    const out = await repl.turn("question");
    expect(out).toContain("answer");
    expect(s.chunks).toEqual([]);
    expect(readdirSync(home).filter((f) => f.startsWith("status.json"))).toEqual([]);
    await repl.jobs.shutdownAll();
  });
});

describe("prompt refresh (glyph-prompt 4.1-4.2)", () => {
  const baseOpts = (home: string, r: StatusReporter) => ({
    home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: "/home/daniel/src/buddy",
    fetch: turnFetch("answer"), reporter: r,
  });

  test("blocked /apply is a single authorization with a visible blocker", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home });
    const repo = tmp();
    mkdirSync(join(repo, "openspec", "changes", "blocked-change"), { recursive: true });
    const repl = new Repl({ home, config: cfg(), auth: {}, cwd: repo, reporter: r });
    await repl.handleCommand("/apply blocked-change");
    expect(repl.agent).toBe("apply");
    expect(repl.userAuthorizedDo).toBe(true);
    expect(s.chunks.join("")).toContain(STATUS_MSG.awaitingAuth);
    expect(s.chunks.join("")).not.toContain("awaiting authorization");
    await repl.jobs.shutdownAll();
  });

  test("plain style stays byte-identical across mode switches and turns", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: true, pids: () => [] });
    const repl = new Repl(baseOpts(home, r));
    const p = () => promptFromRepl({ repl, reporter: r, style: "plain", cwd: repl.cwd, home: "/home/daniel", color: true });
    expect(p()).toBe("buddy(plan)> ");
    await repl.handleCommand("/do add-glyph-prompt");
    expect(p()).toBe("buddy(do)> ");
    await repl.handleCommand("/plan");
    expect(p()).toBe("buddy(plan)> ");
    await repl.jobs.shutdownAll();
  });

  test("styled prompt label follows the active agent and stays out of output", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: true, pids: () => [] });
    const replOpts = baseOpts(home, r);
    const written: string[] = [];
    const repl = new Repl({ ...replOpts, onOutput: (t) => written.push(t) });
    const p = () => promptFromRepl({ repl, reporter: r, style: "minimal", cwd: repl.cwd, home: "/home/daniel", color: true });
    const startup = p();
    expect(startup).toContain("PROPOSE");
    expect(startup).toContain("~/src/buddy");
    expect(startup.endsWith("❯ ")).toBe(true);
    expect(startup).not.toContain("PLAN");
    expect(startup).not.toContain("DO");

    const steps = [
      ["/explore", "EXPLORE"],
      ["/propose", "PROPOSE"],
      ["/update", "UPDATE"],
      ["/apply add-glyph-prompt", "APPLY"],
    ] as const;
    for (const [cmd, label] of steps) {
      await repl.handleCommand(cmd);
      const out = p();
      expect(out).toContain(label);
      expect(out).not.toContain("PLAN");
      expect(out).not.toContain("DO");
      if (cmd === "/apply add-glyph-prompt") expect(out).toContain("add-glyph-prompt");
    }

    // Prompt bytes never pass through onOutput/model history.
    for (const chunk of written) expect(chunk).not.toContain("❯");
    await repl.jobs.shutdownAll();
  });

  test("styled prompt shows the active provider/model and follows an agent override", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: true, pids: () => [] });
    const config = {
      ...cfg(),
      agents: {
        apply: { provider: "opencode-zen" as const, model: "v2", maxContextTokens: 100000 },
      },
    };
    const repl = new Repl({ ...baseOpts(home, r), config });
    const p = () => promptFromRepl({ repl, reporter: r, style: "minimal", cwd: repl.cwd, home: "/home/daniel", color: true, config });
    const startup = p();
    expect(startup).toContain("copilot:m"); // propose → plan mapping
    expect(startup).not.toContain("v2");

    await repl.handleCommand("/apply add-glyph-prompt");
    const afterSwitch = p();
    expect(afterSwitch).toContain("opencode-zen:v2");
    expect(afterSwitch).not.toContain("copilot:m");
    expect(afterSwitch.indexOf("APPLY")).toBeLessThan(afterSwitch.indexOf("add-glyph-prompt"));
    expect(afterSwitch.indexOf("add-glyph-prompt")).toBeLessThan(afterSwitch.indexOf("opencode-zen:v2"));
    expect(afterSwitch.indexOf("opencode-zen:v2")).toBeLessThan(afterSwitch.indexOf("~/src/buddy"));
    expect(afterSwitch.endsWith("❯ ")).toBe(true);
    await repl.jobs.shutdownAll();
  });

  test("non-TTY styled config stays byte-identical plain", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: true, pids: () => [] });
    const repl = new Repl(baseOpts(home, r));
    await repl.handleCommand("/do change-x");
    const p = promptFromRepl({ repl, reporter: r, style: "nerd", cwd: repl.cwd, home: "/home/daniel", color: false });
    expect(p).toBe("buddy(do)> ");
    expect(p).not.toContain(ESC);
    await repl.jobs.shutdownAll();
  });
});

describe("minimal display status parity (3.1/3.4)", () => {
  const minimalCfg = () => ({
    plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 },
    do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 },
    display: { mode: "minimal" as const },
  });
  // Harness notice via repeated identical tool call, so both modes exercise
  // the same state transitions and notices while only screen content differs.
  const enc = new TextEncoder();
  const frame = (id: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: "", tool_calls: [{ index: 0, id, function: { name: "bash", arguments: JSON.stringify({ operation: "read", pid: 999999 }) } }] } }] })}\n\n`;
  const fetchImpl = (() => {
    let n = 0;
    return (async () => new Response(new ReadableStream({ start(c) {
      c.enqueue(enc.encode(frame("c" + ++n)));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
  })();

  test("status sink records and status.json are identical in default and minimal mode", async () => {
    const results: { chunks: string[]; status: any; shown: string }[] = [];
    for (const config of [cfg(), minimalCfg()]) {
      const home = tmp(); await ensureHome(home);
      const chunks: string[] = [];
      const r = new StatusReporter({ sink: (s) => chunks.push(s), home, enabled: true, pids: () => [] });
      let shown = "";
      const repl = new Repl({ home, config, auth: { copilot: { token: "t" } }, cwd: tmp(), fetch: fetchImpl, reporter: r, onOutput: (t) => { shown += t; } });
      await repl.turn("hi");
      await r.flush();
      const status = JSON.parse((await import("node:fs")).readFileSync(join(home, "status.json"), "utf8"));
      // Strip timestamp; only the fixed-vocabulary fields matter for parity.
      delete status.ts;
      results.push({ chunks: chunks.map((c) => c.replace(/ts=[^:]+/g, "ts=*")), status, shown });
      await repl.jobs.shutdownAll();
    }
    expect(results[1]!.chunks).toEqual(results[0]!.chunks);
    expect(results[1]!.status).toEqual(results[0]!.status);
    // Critical harness notice visible in both; minimal adds timestamped tool/token lines only.
    for (const x of results) expect(x.shown).toContain("[harness: stopping");
    expect(results[1]!.shown).toMatch(/\[\d{4}-\d{2}-\d{2}T.*bash read/);
  }, 20000);
});


describe("post-turn prompt spacing (1.3)", () => {
  test("no ad-hoc \\r\\n padding; separate() puts exactly one blank line before the prompt", async () => {
    // The emitter is shared with main.ts via repl.screen; separate() is what
    // main calls instead of the removed `process.stdout.write("\r\n\r\n")`.
    const chunks: string[] = [];
    const w = new ScreenWriter((t) => chunks.push(t));
    w.emit("last output block");
    w.separate();
    expect(chunks.join("") + "buddy(plan)> ").toBe("last output block\n\nbuddy(plan)> ");
    expect(chunks.join("")).not.toContain("\r");
    expect(chunks.join("")).not.toMatch(/\n\n\n/);
  });

  test("repl.screen is the shared emitter used for both output and separation", async () => {
    const home = tmp(); await ensureHome(home);
    const s = sink();
    const r = new StatusReporter({ sink: s.write, home, enabled: false });
    const written: string[] = [];
    const repl = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: tmp(), fetch: turnFetch("answer"), reporter: r, onOutput: (t) => written.push(t) });
    await repl.turn("q");
    const before = written.join("").length;
    repl.screen.separate();
    const sep = written.join("").slice(before);
    expect(sep).toBe("\n"); // output block already ended with \n; one more is one blank line
    await repl.jobs.shutdownAll();
  });
});

describe("markdown piped parity (3.2)", () => {
  test("markdown answer is styled on TTY and byte-identical when piped", async () => {
    const home = tmp(); await ensureHome(home);
    const md = "# Title\n**bold** and `code`";
    let colored = "", plain = "";
    const r1 = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: tmp(), fetch: turnFetch(md), color: true, onOutput: (t) => { colored += t; } });
    await r1.turn("q");
    expect(colored).toContain("\x1b[1m# Title\x1b[0m");
    expect(colored).toContain("\x1b[1mbold\x1b[0m");
    expect(colored).toContain("\x1b[90m`code`\x1b[0m");
    await r1.jobs.shutdownAll();
    const r2 = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: tmp(), fetch: turnFetch(md), onOutput: (t) => { plain += t; } });
    await r2.turn("q");
    expect(plain).toContain(md);
    expect(plain).not.toContain("\x1b");
    await r2.jobs.shutdownAll();
  });
});

describe("masked key entry interrupt (ponytail-fixes 2.2)", () => {
  test("Ctrl-C restores raw mode before exiting", async () => {
    const stdin = process.stdin as any;
    const origRaw = stdin.setRawMode;
    const origExit = process.exit;
    const rawCalls: boolean[] = [];
    let exitCode: unknown = null;
    stdin.setRawMode = (v: boolean) => { rawCalls.push(v); };
    (process as any).exit = ((c: number) => { exitCode = c; throw new Error("__exit__"); }) as any;
    try {
      const p = maskedPrompt("key: ");
      let thrown: unknown = null;
      try { process.stdin.emit("data", "\u0003"); } catch (e) { thrown = e; }
      expect(String((thrown as Error)?.message)).toBe("__exit__");
      expect(exitCode).toBe(130);
      expect(rawCalls).toEqual([true, false]);
      void p;
    } finally {
      stdin.setRawMode = origRaw;
      (process as any).exit = origExit;
    }
  });
});
