import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureHome } from "../src/config.js";
import { buildPrefix, coalesceObservations, dispatchBatch, estimateMessages, preflightCheck } from "../src/conversation.js";
import { JobManager } from "../src/jobs.js";
import { Repl } from "../src/repl.js";

const tmp = () => mkdtempSync(join(tmpdir(), "bc-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function fakeFetch(text: string, calls: any[] = []) {
  const enc = new TextEncoder();
  const frames = [`data: ${JSON.stringify({ choices: [{ delta: { content: text, tool_calls: calls } }] })}\n\n`, "data: [DONE]\n\n"];
  return (async () => new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } }) as any, { status: 200 })) as any;
}

describe("conversation batching + budget", () => {
  test("two independent jobs start before completion; order kept", async () => {
    const j = new JobManager(tmp());
    const t0 = Date.now();
    const res = await dispatchBatch(j, [
      { id: "1", name: "bash", arguments: { operation: "execute", command: "sleep 1; echo one" } },
      { id: "2", name: "bash", arguments: { operation: "execute", command: "sleep 1; echo two" } },
    ], process.cwd());
    expect(Date.now() - t0).toBeLessThan(900);
    expect(res.map((r) => r.id)).toEqual(["1", "2"]);
    await sleep(1300);
    const { obs, views } = await coalesceObservations(j, res.map((r) => Number(r.output.match(/pid=(\d+)/)?.[1])));
    expect(obs).toMatch(/one/); expect(obs).toMatch(/two/);
    expect(views).toHaveLength(2);
    await j.shutdownAll();
  });
  test("quiet running job yields no observation (zero polling)", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("sleep 3");
    const { obs } = await coalesceObservations(j, [r.pid]);
    expect(obs).toBeNull();
    await j.shutdownAll();
  });
  test("streaming prints each chunk once (no cumulative repeat)", async () => {
    const { Repl } = await import("../src/repl.js");
    const { ensureHome } = await import("../src/config.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string, usage?: unknown) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }], ...(usage ? { usage } : {}) })}\n\n`;
    const fetchImpl = (async () => new Response(new ReadableStream({ start(c) {
      for (const f of ["Hello", ", ", "world"] ) c.enqueue(enc.encode(sse(f)));
      c.enqueue(enc.encode(sse("", { prompt_tokens: 100, completion_tokens: 20 })));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    let out = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { out += t; } });
    const text = await r.turn("hi");
    expect(out.startsWith("Hello, world")).toBe(true);
    expect(out).toMatch(/\[tokens ↑100 ↓20/);
    expect(out).not.toMatch(/\(est\)/);
    expect(text).toBe("Hello, world");
    await r.jobs.shutdownAll();
  });
  test("local provider request shape: base, bearer, no session header; key required", async () => {
    const { Repl } = await import("../src/repl.js");
    const savedKey = process.env.UNSLOTH_API_KEY; delete process.env.UNSLOTH_API_KEY;
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "local" as const, model: "unsloth/Qwen4-35B-A3B-GGUF", maxContextTokens: 32768, baseUrl: "http://localhost:8888/v1" }, do: { provider: "local" as const, model: "m", maxContextTokens: 32768 } };
    const seen: { url: string; headers: any }[] = [];
    const enc = new TextEncoder();
    const f = (async (url: string, init: any) => { seen.push({ url, headers: init.headers }); return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n')); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 }); }) as any;
    const r = new Repl({ home, config: cfg, auth: { unsloth: { apiKey: "k" } }, cwd: tmp(), fetch: f });
    await r.turn("hi");
    expect(seen[0].url).toBe("http://localhost:8888/v1/chat/completions");
    expect(seen[0].headers.authorization).toBe("Bearer k");
    expect(seen[0].headers["x-opencode-session"]).toBeUndefined();
    const r2 = new Repl({ home, config: cfg, auth: {}, cwd: tmp(), fetch: f });
    try { await expect(r2.turn("hi")).rejects.toThrow(/UNSLOTH_API_KEY/); }
    finally { if (savedKey !== undefined) process.env.UNSLOTH_API_KEY = savedKey; }
    await r.jobs.shutdownAll(); await r2.jobs.shutdownAll();
  });
  test("compaction: preserves pairing, announces, continues; disabled stops visibly", async () => {
    const { compactHistory } = await import("../src/conversation.js");
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const hist = [
      { role: "user" as const, content: "goal one: refactor auth" },
      { role: "assistant" as const, content: "doing" },
      { role: "tool" as const, content: "[c1] ok: started pid=1" },
      { role: "user" as const, content: "[jobs]\n[job pid=1 state=exited exit=0]" },
      { role: "assistant" as const, content: "done that" },
      { role: "user" as const, content: "now do second thing please" },
    ];
    const c = compactHistory(hist, 60, { change: "ch" });
    expect(c.compacted).toBeGreaterThan(0);
    expect(c.messages[0].content).toMatch(/context compaction/);
    expect(c.messages[0].content).toMatch(/refactor auth/);
    expect(c.messages[c.messages.length - 1].content).toMatch(/second thing/);
    const roles = c.messages.map((m) => m.role);
    expect(roles).not.toContain("tool"); // tool msgs summarized, never stranded first
    // REPL level: tiny budget + autoCompact on compacts and still calls provider once.
    const home = tmp(); await ensureHome(home);
    const mkCfg = (autoCompact?: boolean) => ({ plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 5000, ...(autoCompact === undefined ? {} : { autoCompact }) }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 5000 } });
    let calls = 0;
    const enc = new TextEncoder();
    const f = (async () => { calls++; return new Response(new ReadableStream({ start(cc) { cc.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')); cc.enqueue(enc.encode("data: [DONE]\n\n")); cc.close(); } }) as any, { status: 200 }); }) as any;
    const big = "x".repeat(2000);
    const rOn = new Repl({ home, config: mkCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f });
    for (let i = 0; i < 6; i++) await rOn.turn(`${big} ${i}`);
    expect(calls).toBe(6); // every turn completed; compaction bridged the budget
    const rOff = new Repl({ home, config: mkCfg(false), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f });
    const before = calls;
    let out = "";
    for (let i = 0; i < 6; i++) out = await rOff.turn(`${big} ${i}`);
    expect(out).toMatch(/context limit/);
    expect(calls - before).toBeLessThan(6); // disabled: oversized turns made no provider call
    await rOn.jobs.shutdownAll(); await rOff.jobs.shutdownAll();
  });
  test("text tool-call attempt gets visible harness notice, spawns nothing", async () => {
    const { Repl } = await import("../src/repl.js");
    const { ensureHome, PLAN_PROMPT } = await import("../src/config.js");
    expect(PLAN_PROMPT).toMatch(/structured bash tool call/);
    expect(PLAN_PROMPT).toMatch(/Search first, read second/);
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const body = 'I will check.\n<tool_call>{"name":"bash","arguments":{"operation":"execute"}}\n</tool_call>';
    const f = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(`data: {"choices":[{"delta":{"content":${JSON.stringify(body)}}}]}\n\n`)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 })) as any;
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f });
    const out = await r.turn("check state");
    expect(out).toMatch(/never executes/);
    expect(r.jobs.size).toBe(0);
    await r.jobs.shutdownAll();
  });
  test("agentic loop stops stalled rounds, backstop caps pathological loops", async () => {
    const { Repl, MAX_STALLED_ROUNDS } = await import("../src/repl.js");
    const { ensureHome } = await import("../src/config.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    let calls = 0;
    const f = (async () => { calls++; return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(`data: {"choices":[{"delta":{"content":"working","tool_calls":[{"index":0,"id":"c${calls}","function":{"name":"bash","arguments":"{\\"operation\\":\\"status\\",\\"pid\\":1}"}}]}}]}\n\n`)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 }); }) as any;
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f });
    const out = await r.turn("loop forever");
    expect(calls).toBe(MAX_STALLED_ROUNDS + 1);
    expect(out).toMatch(/no new output/);
    await r.jobs.shutdownAll();
  });
  test("configured maxAgentTurns stops with its number; early answer unaffected", async () => {
    const { MAX_AGENT_TURNS } = await import("../src/repl.js");
    expect(MAX_AGENT_TURNS).toBe(100); // default constant kept for compatibility
    const { ensureHome } = await import("../src/config.js");
    const home = tmp(); await ensureHome(home);
    const base = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const cfg = { ...base, maxAgentTurns: 3 };
    const enc = new TextEncoder();
    // Unique arguments each round so the stalled-round guard stays at 0 and the
    // max-turns backstop is the one that fires.
    let calls = 0;
    const looping = (async () => { calls++; return new Response(new ReadableStream({ start(c) {
      c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "", tool_calls: [{ index: 0, id: "c" + calls, function: { name: "noop", arguments: JSON.stringify({ n: calls }) } }] } }] })}\n\n`));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 }); }) as any;
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: looping });
    const out = await r.turn("loop forever");
    expect(calls).toBe(3);
    expect(out).toMatch(/stopped after 3 tool rounds/);
    await r.jobs.shutdownAll();

    // A model that answers before the limit completes normally with no notice.
    const early = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fakeFetch("done", []) });
    const out2 = await early.turn("quick question");
    expect(out2).toMatch(/done/);
    expect(out2).not.toMatch(/stopped after/);
    await early.jobs.shutdownAll();
  });
  test("prefix single copy; preflight pauses on budget", () => {
    const p = buildPrefix("prompt", ["g1"], "- s: d [p]");
    expect(p.match(/prompt/g)?.length).toBe(1);
    const big = [{ role: "system" as const, content: "x".repeat(1000) }];
    expect(preflightCheck(big, { maxTokens: 10 }).ok).toBe(false);
    expect(estimateMessages(big)).toBeGreaterThan(0);
  });
  test("invalid batch item errors without spawn", async () => {
    const j = new JobManager(tmp());
    const before = j.size;
    const res = await dispatchBatch(j, [{ id: "x", name: "rm", arguments: {} }], process.cwd());
    expect(res[0].ok).toBe(false);
    expect(j.size).toBe(before);
  });
});

describe("repl modes + guidance edits", () => {
  async function setup() {
    const home = tmp();
    await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    return { home, cfg };
  }
  test("starts plan; /do needs explicit user command; switch blocked with live jobs", async () => {
    const { home, cfg } = await setup();
    const r = new Repl({ home, config: cfg, auth: {}, cwd: tmp(), fetch: fakeFetch("hi") });
    expect(r.mode).toBe("plan");
    expect(r.userAuthorizedDo).toBe(false);
    expect(await r.handleCommand("/do ch")).toMatch(/mode=do/);
    expect(r.userAuthorizedDo).toBe(true);
    r.jobs.execute("sleep 5");
    expect(await r.handleCommand("/plan")).toMatch(/active jobs/);
    await r.jobs.shutdownAll();
  });
  test("separate model per mode + fresh handoff", async () => {
    const { home } = await setup();
    const seen: string[] = [];
    const cfg = { plan: { provider: "opencode-zen" as const, model: "zp", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "gm", maxContextTokens: 100000 } };
    const f = ((url: string, init: any) => { seen.push(url + JSON.stringify(init.body).slice(0, 200)); return fakeFetch("ok")(); }) as any;
    const r = new Repl({ home, config: cfg, auth: { zen: { apiKey: "z" }, go: { apiKey: "g" } }, cwd: tmp(), fetch: f });
    await r.turn("hello");
    expect(seen.join()).toMatch(/zp/);
    await r.handleCommand("/do ch");
    await r.turn("build");
    expect(seen.join()).toMatch(/gm/);
    expect(seen[0]).toMatch(/inference\/openai\/v1/);
    expect(seen[1]).toMatch(/inference\/go\/openai\/v1/);
    await r.jobs.shutdownAll();
  });
  test("plan guidance-edit request stays in plan (fixture)", async () => {
    const { home, cfg } = await setup();
    const repo = tmp();
    require("node:fs").writeFileSync(join(repo, "AGENTS.md"), "rules");
    const r = new Repl({ home, config: cfg, auth: { copilot: { token: "t" } }, cwd: repo, fetch: fakeFetch("edited guidance only, no code changes") });
    const out = await r.turn("update AGENTS.md planning rule");
    expect(out).toMatch(/edited/);
    expect(r.mode).toBe("plan");
    await r.jobs.shutdownAll();
  });
});
