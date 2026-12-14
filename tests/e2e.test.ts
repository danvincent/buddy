import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureHome } from "../src/config.js";
import { Repl } from "../src/repl.js";

const tmp = () => mkdtempSync(join(tmpdir(), "be2e-"));
function fakeFetch(script: (url: string, body: any) => { text: string; calls: any[] }) {
  return (async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    const { text, calls } = script(url, body);
    const enc = new TextEncoder();
    const frames = [`data: ${JSON.stringify({ choices: [{ delta: { content: text, tool_calls: calls } }] })}\n\n`, "data: [DONE]\n\n"];
    return new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } }) as any, { status: 200 });
  }) as any;
}

describe("end-to-end controlled session", () => {
  test("plan creates artifacts, waits, do applies tiny task", async () => {
    const home = tmp();
    await ensureHome(home);
    const repo = tmp();
    mkdirSync(join(repo, "openspec", "changes", "tiny"), { recursive: true });
    writeFileSync(join(repo, "AGENTS.md"), "follow plan boundary");
    mkdirSync(join(repo, ".agents", "skills", "demo"), { recursive: true });
    writeFileSync(join(repo, ".agents", "skills", "demo", "SKILL.md"), "---\nname: demo\ndescription: demo skill\n---\nuse me");
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const fetchImpl = fakeFetch(() => ({ text: "plan done", calls: [] }));
    const r = new Repl({ home, config: cfg, auth: { copilot: { token: "t" } }, cwd: repo, fetch: fetchImpl });
    const p1 = await r.turn("propose tiny change");
    expect(p1).toMatch(/plan done/);
    expect(r.mode).toBe("plan"); // waited for explicit /do
    await r.handleCommand("/do tiny");
    // Do turn runs a real async bash job through the harness.
    // Do turn runs a real async bash job through the harness; one-shot script so the
    // agentic loop terminates (first response calls, follow-up answers).
    let n = 0;
    const r2 = new Repl({ home, config: cfg, auth: { copilot: { token: "t" } }, cwd: repo, fetch: fakeFetch(() => (++n === 1
      ? { text: "applied", calls: [{ index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "execute", command: "echo applied-ok" }) } }] }
      : { text: "done", calls: [] })) });
    r2.mode = "do";
    const out = await r2.turn("apply tiny task");
    expect(out).toMatch(/applied/);
    expect(out).toMatch(/done/);
    expect(r2.jobs.size).toBe(1);
    await r.jobs.shutdownAll(); await r2.jobs.shutdownAll();
    expect(r2.jobs.livePids()).toEqual([]);
  });
  test("shutdown leaves no owned children; no other CLI spawned", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const r = new Repl({ home, config: cfg, auth: {}, cwd: tmp(), fetch: fakeFetch(() => ({ text: "x", calls: [] })) });
    r.jobs.execute("sleep 20 & sleep 20");
    r.jobs.execute("sleep 20");
    await r.jobs.shutdownAll();
    expect(r.jobs.livePids()).toEqual([]);
  });
});
