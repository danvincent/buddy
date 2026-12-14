import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatRoster, listChanges, parseChangeList, relativeTime, ROSTER_LIMIT } from "../src/openspec.js";
import { changeRepo } from "./fixtures.js";

const tmp = () => mkdtempSync(join(tmpdir(), "bos-"));

const entry = (name: string, done: number, total: number, ageMin: number, base = Date.now()) => ({
  name, completedTasks: done, totalTasks: total,
  lastModified: new Date(base - ageMin * 60000).toISOString(),
});

describe("openspec roster", () => {
  test("parses list output; sorts newest first; caps with total", () => {
    const now = Date.now();
    const changes = Array.from({ length: ROSTER_LIMIT + 3 }, (_, i) => entry(`c${i}`, i, 10, i * 70, now));
    const list = { root: "/repo", changes };
    const out = formatRoster(list, ROSTER_LIMIT, now);
    expect(out).toMatch(/OpenSpec changes \(11\)/);
    expect(out.indexOf("c0")).toBeLessThan(out.indexOf("c1"));
    expect(out).toMatch(/\+3 more/);
    expect(out).not.toContain("c10");
  });
  test("empty list and missing root degrade visibly", () => {
    expect(formatRoster({ root: "/r", changes: [] })).toMatch(/none/);
    expect(formatRoster({ root: null, changes: [] })).toMatch(/no project root/);
  });
  test("relative time buckets", () => {
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(relativeTime(iso(now), now)).toBe("just now");
    expect(relativeTime(iso(now - 30 * 60000), now)).toBe("30m ago");
    expect(relativeTime(iso(now - 5 * 3600000), now)).toBe("5h ago");
    expect(relativeTime(iso(now - 4 * 86400000), now)).toBe("4d ago");
    expect(relativeTime("not-a-date", now)).toBe("unknown age");
  });
  test("parse rejects garbage; live list returns shaped data", () => {
    expect(() => parseChangeList("nope")).toThrow();
    const live = listChanges("/home/daniel/source/buddy");
    if ("error" in live) throw new Error(`live list failed: ${live.error}`);
    expect(Array.isArray(live.changes)).toBe(true);
    expect(typeof live.root).toBe("string");
  });
  test("missing CLI surfaces as message, not a throw", () => {
    const saved = process.env.PATH;
    process.env.PATH = "/nonexistent-dir-xyz";
    try {
      const r = listChanges("/tmp");
      expect("error" in r).toBe(true);
    } finally { process.env.PATH = saved; }
  });
  test("roster injected on switch; history cleared; selection noted", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const r = new Repl({ home, config: cfg, auth: {}, cwd: tmp() });
    const msg = await r.handleCommand("/plan");
    expect(msg).toMatch(/mode=plan/);
    const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toMatch(/\[openspec\]/);
    expect(hist).toMatch(/no project root/);
    const r2 = new Repl({ home, config: cfg, auth: {}, cwd: changeRepo() });
    await r2.handleCommand("/plan fixture-change");
    const hist2 = ((r2 as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist2).toMatch(/OpenSpec changes \(\d+\)/);
    expect(hist2).toMatch(/Selected: fixture-change/);
    expect(((r2 as any).history as unknown[]).length).toBe(1); // fresh history, roster only
    await r.jobs.shutdownAll(); await r2.jobs.shutdownAll();
  });
  test("apply handoff parses tasks, caps, blocked state", async () => {
    const { parseApplyHandoff, applyHandoff } = await import("../src/openspec.js");
    const fixture = JSON.stringify({
      changeName: "demo", progress: { total: 14, complete: 3 }, state: "ready",
      instruction: "Read context files, work through pending tasks.",
      tasks: Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, description: `task ${i} do the thing`, done: i < 2 })),
      contextFiles: { proposal: ["p.md"], specs: ["s.md"], design: ["d.md"], tasks: ["t.md"] },
    });
    const h = parseApplyHandoff(fixture, 8, 3);
    expect(h.ready).toBe(true);
    expect(h.text).toMatch(/\[openspec apply demo\] 3\/14 tasks complete \(ready\)/);
    expect(h.text).toMatch(/- \[ \] task 2 do the thing/);
    expect(h.text).toMatch(/- \[ \] task 9 do the thing/);
    expect(h.text).not.toContain("task 10");
    expect(h.text).toMatch(/\+2 more tasks/);
    expect(h.text).toMatch(/read: p\.md/);
    expect(h.text).toMatch(/\+1 more files/);
    const blocked = parseApplyHandoff(JSON.stringify({
      changeName: "b", progress: { total: 2, complete: 0 }, state: "blocked",
      missingArtifacts: ["specs"], tasks: [], contextFiles: {},
    }));
    expect(blocked.ready).toBe(false);
    expect(blocked.text).toMatch(/missing: specs/);
    expect(() => parseApplyHandoff("garbage")).toThrow();
    const repo = changeRepo();
    const live = applyHandoff("fixture-change", repo);
    if ("error" in live) throw new Error(`live handoff failed: ${live.error}`);
    expect(live.text).toMatch(/\[openspec apply fixture-change\]/);
  });
  test("/do named change preloads handoff; mode and auth recorded", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const r = new Repl({ home, config: cfg, auth: {}, cwd: changeRepo() });
    const msg = await r.handleCommand("/do fixture-change");
    expect(msg).toMatch(/mode=do change=fixture-change/);
    expect(r.mode).toBe("do");
    expect(r.userAuthorizedDo).toBe(true);
    const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toMatch(/\[openspec apply fixture-change\]/);
    expect(hist).toMatch(/read: .*tasks\.md/);
    await r.jobs.shutdownAll();
  });
  test("/do bare asks with roster; unknown change leaves mode unchanged", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const { execFileSync } = await import("node:child_process");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const r = new Repl({ home, config: cfg, auth: {}, cwd: changeRepo() });
    const ask = await r.handleCommand("/do");
    expect(ask).toMatch(/which change to apply/);
    expect(ask).toMatch(/fixture-change/);
    expect(r.mode).toBe("plan"); // no switch without selection
    expect(r.userAuthorizedDo).toBe(false);
    const unknown = await r.handleCommand("/do no-such-change-xyz");
    expect(unknown).toMatch(/unknown change/);
    expect(r.mode).toBe("plan");
    expect(r.selectedChange).toBeNull();
    // Empty repo root: bare usage, no crash.
    const empty = tmp();
    execFileSync("openspec", ["init", "--tools", "none", "."], { cwd: empty, stdio: "ignore" });
    const r3 = new Repl({ home, config: cfg, auth: {}, cwd: empty });
    expect(await r3.handleCommand("/do")).toMatch(/no OpenSpec changes here/);
    await r.jobs.shutdownAll(); await r3.jobs.shutdownAll();
  });
  test("degraded access: missing CLI and no root never write, mode still usable", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const { existsSync, readdirSync } = await import("node:fs");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const cwd = tmp();
    const savedPath = process.env.PATH;
    process.env.PATH = "/nonexistent-dir-xyz";
    try {
      const r = new Repl({ home, config: cfg, auth: {}, cwd });
      expect(await r.handleCommand("/plan")).toMatch(/mode=plan/);
      const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
      expect(hist).toMatch(/openspec CLI not found/);
      // Explicit change still switches (cannot validate without CLI), with a notice instead of context.
      expect(await r.handleCommand("/do some-change")).toMatch(/mode=do/);
      const hist2 = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
      expect(hist2).toMatch(/openspec CLI not found/);
      await r.jobs.shutdownAll();
    } finally { process.env.PATH = savedPath; }
    expect(readdirSync(cwd)).not.toContain("openspec");
    expect(existsSync("/nonexistent-dir-xyz")).toBe(false);
  });
  test("end-to-end: /plan then /do puts apply context in the first model turn", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100000 } };
    const bodies: any[] = [];
    const enc = new TextEncoder();
    const f = (async (url: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 });
    }) as any;
    const t0 = Date.now();
    const r = new Repl({ home, config: cfg, auth: { copilot: { token: "t" } }, cwd: changeRepo(), fetch: f });
    const tPlan = Date.now();
    await r.handleCommand("/plan");
    const tPlanMs = Date.now() - tPlan;
    await r.handleCommand("/do fixture-change");
    const tDoMs = Date.now() - tPlan - tPlanMs;
    // /apply / /do is the authorization and preloads context; no model turn fires
    // until the user's next instruction (no second approval, but still one prompt).
    expect(bodies.length).toBe(0);
    await r.turn("apply it");
    expect(bodies.length).toBe(1);
    // First model turn already carries roster + handoff: no discovery calls needed.
    const first = JSON.stringify(bodies[0]);
    expect(first).toMatch(/OpenSpec changes/);
    expect(first).toMatch(/\[openspec apply fixture-change\]/);
    expect(first).toMatch(/read: .*tasks\.md/);
    expect(tPlanMs).toBeLessThan(8000);
    expect(tDoMs).toBeLessThan(8000);
    await r.jobs.shutdownAll();
  });
});
