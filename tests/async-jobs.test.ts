import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureHome } from "../src/config.js";
import { Repl } from "../src/repl.js";
import { changeRepo } from "./fixtures.js";

const tmp = () => mkdtempSync(join(tmpdir(), "buddy-async-"));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
const call = (id: string, command: string, index = 0) => ({ index, id, function: { name: "bash", arguments: JSON.stringify({ operation: "execute", command }) } });
function response(content: string, calls: unknown[] = []) {
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content, tool_calls: calls } }] })}\n\ndata: [DONE]\n\n`, { status: 200 });
}

describe("async job delivery", () => {
  test("quiet delayed jobs do not poll provider and their completion reaches model", async () => {
    const home = tmp(); await ensureHome(home);
    const bodies: any[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1
        ? response("running", [call("a", "sleep 0.4; printf alpha"), call("b", "sleep 0.4; printf beta", 1)])
        : response("finished");
    }) as any;
    const logPaths: string[] = [];
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (s) => { const m = s.match(/log (\S+)/); if (m) logPaths.push(m[1]); else if (/\.log\b/.test(s)) logPaths.push(s.trim()); } });
    const turn = repl.turn("run both");
    try {
      await sleep(200);
      expect(bodies.length).toBe(1);
      expect(repl.jobs.livePids()).toHaveLength(2);
      expect(await turn).toContain("finished");
      expect(bodies.length).toBe(2);
      const messages = bodies[1].messages;
      expect(messages.filter((m: any) => m.role === "tool").map((m: any) => m.tool_call_id)).toEqual(["a", "b"]);
      const observations = messages.filter((m: any) => m.role === "user" && m.content.startsWith("[jobs]"));
      expect(observations).toHaveLength(1);
      expect(observations[0].content).toContain("alpha");
      expect(observations[0].content).toContain("beta");
      expect((observations[0].content.match(/state=exited/g) ?? [])).toHaveLength(2);
      // On-screen roll-up keeps log paths and read hints but no body lines.
      const screen = logPaths.join(" ");
      expect(screen).not.toContain("alpha");
      expect(screen).not.toContain("beta");
      const { readFileSync } = await import("node:fs");
      const full = logPaths.map((p) => readFileSync(p, "utf8")).join("");
      expect(full.length).toBeGreaterThan(0);
    } finally { await repl.jobs.shutdownAll(); }
  });
  test("sequential shell commands retain dependency order", async () => {
    const home = tmp(); await ensureHome(home);
    const bodies: any[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1 ? response("running", [call("a", "printf first && printf second")]) : response("done");
    }) as any;
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: tmp(), fetch: fetchImpl });
    try {
      await repl.turn("run");
      expect(JSON.stringify(bodies.slice(1))).toContain("firstsecond");
    } finally { await repl.jobs.shutdownAll(); }
  });

  test("completion during inference is queued and delivered without concurrent requests", async () => {
    const home = tmp(); await ensureHome(home);
    const bodies: any[] = [];
    let inFlight = 0, maxInFlight = 0;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      const n = bodies.length;
      if (n === 2) await sleep(350);
      inFlight--;
      return n === 1 ? response("running", [call("a", "printf start; sleep 0.2; printf end")]) : response("done");
    }) as any;
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: tmp(), fetch: fetchImpl });
    try {
      await repl.turn("run");
      expect(maxInFlight).toBe(1);
      expect(bodies).toHaveLength(3);
      const all = JSON.stringify(bodies[2].messages);
      expect(all).toContain("start");
      expect(all).toContain("end");
      expect((all.match(/state=exited/g) ?? [])).toHaveLength(1);
    } finally { await repl.jobs.shutdownAll(); }
  });
  test("coalescing respects the aggregate byte budget and reports each terminal once", async () => {
    const { JobManager } = await import("../src/jobs.js");
    const { coalesceObservations } = await import("../src/conversation.js");
    const jobs = new JobManager(tmp());
    const a = jobs.execute("head -c 10000 /dev/zero | tr '\\0' a");
    const b = jobs.execute("head -c 10000 /dev/zero | tr '\\0' b");
    try {
      while (jobs.livePids().length) await sleep(20);
      const first = await coalesceObservations(jobs, jobs.pendingPids(), 100);
      expect(first.views.reduce((n, v) => n + Buffer.byteLength(v.bytes), 0)).toBeLessThanOrEqual(100);
      expect(first.views).toHaveLength(1);
      const second = await coalesceObservations(jobs, jobs.pendingPids(), 100);
      expect(second.views).toHaveLength(1);
      expect(new Set([...first.views, ...second.views].map((v) => v.pid))).toEqual(new Set([a.pid, b.pid]));
      expect(jobs.pendingPids()).toEqual([]);
    } finally { await jobs.shutdownAll(); }
  });
  test("switch approval is not presented until a mixed batch's job completes", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    let output = "";
    const fetchImpl = (async () => response("", [
      call("a", "sleep 0.3; printf complete"),
      { index: 1, id: "b", function: { name: "switch", arguments: JSON.stringify({ target: "apply", change: "fixture-change" }) } },
    ])) as any;
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: repo, fetch: fetchImpl, onOutput: (s) => { output += s; } });
    const turn = repl.turn("prepare");
    try {
      await sleep(200);
      expect(output).not.toContain("[switch proposal]");
      expect(await turn).toContain("[switch proposal]");
      expect(repl.jobs.livePids()).toEqual([]);
      expect(output).toContain("[switch proposal]");
      expect(JSON.stringify((repl as any).history)).toContain("state=exited");
    } finally { await repl.jobs.shutdownAll(); }
  });
  test("completed and unknown PIDs are never signaled", async () => {
    const { spyOn } = await import("bun:test");
    const { JobManager } = await import("../src/jobs.js");
    const jobs = new JobManager(tmp());
    const { pid } = jobs.execute("exit 0");
    while (jobs.livePids().length) await sleep(20);
    const spy = spyOn(process, "kill");
    try {
      await jobs.cancel(pid);
      await expect(jobs.cancel(999999999)).rejects.toThrow("unknown job");
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); await jobs.shutdownAll(); }
  });
  test("CLI SIGINT cancels the running job and accepts another prompt", async () => {
    const { writeFileSync } = await import("node:fs");
    const home = tmp(); await ensureHome(home);
    let requests = 0;
    const server = Bun.serve({ port: 0, fetch() {
      requests++;
      return requests === 1 ? response("running", [call("a", "sleep 10")]) : response("ready");
    } });
    const local = { provider: "local", model: "m", maxContextTokens: 100000, baseUrl: `http://127.0.0.1:${server.port}` };
    writeFileSync(join(home, "config.json"), JSON.stringify({ plan: local, do: local }));
    const proc = Bun.spawn([process.execPath, "run", "src/main.ts"], {
      cwd: process.cwd(), env: { ...process.env, BUDDY_HOME: home, UNSLOTH_API_KEY: "fixture" },
      stdin: "pipe", stdout: "pipe", stderr: "pipe",
    });
    const stdout = new Response(proc.stdout).text();
    const stderr = new Response(proc.stderr).text();
    try {
      proc.stdin.write("run\n"); proc.stdin.flush();
      for (let i = 0; i < 100 && requests < 1; i++) await sleep(20);
      expect(requests).toBe(1);
      await sleep(100);
      proc.kill("SIGINT");
      await sleep(250);
      proc.stdin.write("continue\n"); proc.stdin.flush();
      for (let i = 0; i < 100 && requests < 2; i++) await sleep(20);
      expect(requests).toBe(2);
      proc.stdin.write("/exit\n"); proc.stdin.flush();
      expect(await proc.exited).toBe(0);
      expect(await stdout).toContain("cancelled");
      expect(await stderr).toContain("Interrupted");
    } finally { proc.kill(); server.stop(true); }
  }, 10000);
  test("split UTF-8 output waits for a complete character", async () => {
    const home = tmp(); await ensureHome(home);
    const bodies: any[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1
        ? response("running", [call("a", "printf '\\342\\202'; sleep 0.2; printf '\\254'")])
        : response("done");
    }) as any;
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: tmp(), fetch: fetchImpl });
    try {
      await repl.turn("run");
      const history = JSON.stringify(bodies.slice(1));
      expect(history).toContain("€");
      expect(history).not.toContain("�");
    } finally { await repl.jobs.shutdownAll(); }
  });

  test("abort wakes quiet wait without another provider request", async () => {
    const home = tmp(); await ensureHome(home);
    let requests = 0;
    const fetchImpl = (async () => { requests++; return requests === 1 ? response("running", [call("a", "sleep 10")]) : response("ready"); }) as any;
    const repl = new Repl({ home, config: cfg, auth: { copilot: { token: "test" } }, cwd: tmp(), fetch: fetchImpl });
    const controller = new AbortController();
    const turn = repl.turn("run", controller.signal);
    await sleep(150);
    const pid = repl.jobs.livePids()[0];
    expect(pid).toBeDefined();
    controller.abort(new Error("cancelled by user"));
    try {
      await expect(turn).rejects.toThrow("cancelled by user");
      expect(requests).toBe(1);
      expect(repl.jobs.livePids()).toEqual([]);
      expect(repl.jobs.status(pid).state).toBe("cancelled");
      expect(JSON.stringify((repl as any).history)).toContain("state=cancelled");
      expect(await repl.turn("continue")).toContain("ready");
      expect(requests).toBe(2); // interrupted job was not replayed
    } finally { await repl.jobs.shutdownAll(); }
  });
});
