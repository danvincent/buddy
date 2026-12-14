import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENTS, agentConfig, agentMode, AGENT_PROMPTS, SYSTEM_PROMPT, detectPromptConflicts,
  ensureHome, loadAgentPrompt, loadSystemPrompt, validateConfig,
  USER_OWNED_PROMPT_CONFIG, STOCK_PLAN_TEMPLATE, STOCK_DO_TEMPLATE,
} from "../src/config.js";
import {
  bashToolSchema, switchToolSchema, modelToolSchemas, validateSwitchArgs, accumulateToolDeltas,
  type ToolCall,
} from "../src/providers.js";
import { toolResultsToMsgs } from "../src/conversation.js";
import { Repl } from "../src/repl.js";
import { changeRepo } from "./fixtures.js";
import { AgentState, STATUS_MSG, StatusReporter } from "../src/status.js";

const tmp = () => mkdtempSync(join(tmpdir(), "opsx-agents-"));
const cfg = (overrides: Record<string, unknown> = {}) => ({
  plan: { provider: "copilot" as const, model: "plan-m", maxContextTokens: 100000 },
  do: { provider: "copilot" as const, model: "do-m", maxContextTokens: 100000 },
  ...overrides,
} as any);

function fakeFetch(script: (n: number, body: any) => { text: string; calls: any[] }) {
  let n = 0;
  return (async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    const { text, calls } = script(++n, body);
    const enc = new TextEncoder();
    const frames = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: text, tool_calls: calls } }] })}\n\n`,
      "data: [DONE]\n\n",
    ];
    return new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } }) as any, { status: 200 });
  }) as any;
}

const switchCall = (id: string, change: string): any => ({
  index: 0, id, function: { name: "switch", arguments: JSON.stringify({ target: "apply", change }) },
});

describe("1.1 agent identities + model mapping", () => {
  test("exactly four agents, mode compatibility mapping", () => {
    expect([...AGENTS]).toEqual(["explore", "propose", "update", "apply"]);
    expect(agentMode("explore")).toBe("plan");
    expect(agentMode("propose")).toBe("plan");
    expect(agentMode("update")).toBe("plan");
    expect(agentMode("apply")).toBe("do");
  });
  test("legacy plan/do config maps; explicit overrides honored; no overwrite", () => {
    const legacy = cfg();
    for (const a of ["explore", "propose", "update"] as const) expect(agentConfig(legacy, a).model).toBe("plan-m");
    expect(agentConfig(legacy, "apply").model).toBe("do-m");
    const withOverride = cfg({ agents: { propose: { provider: "copilot", model: "custom", maxContextTokens: 1000 } } });
    expect(agentConfig(withOverride, "propose").model).toBe("custom");
    expect(agentConfig(withOverride, "update").model).toBe("plan-m");
    expect(withOverride.plan.model).toBe("plan-m");
    expect(withOverride.do.model).toBe("do-m");
    expect(() => validateConfig(cfg({ agents: { apply: { provider: "bad", model: "m", maxContextTokens: 1 } } }))).toThrow(/agents\.apply/);
  });
});

describe("1.2 prompt seeding + migration", () => {
  test("fresh home seeds private system.md and four agent prompts", async () => {
    const h = tmp();
    await ensureHome(h);
    expect(existsSync(join(h, "system.md"))).toBe(true);
    expect((statSync(join(h, "system.md")).mode & 0o777)).toBe(0o600);
    for (const a of AGENTS) {
      const p = join(h, "agents", `${a}.md`);
      expect(existsSync(p)).toBe(true);
      expect((statSync(p).mode & 0o777)).toBe(0o600);
      expect(readFileSync(p, "utf8").toLowerCase()).toContain(`agent: ${a}`);
    }
    expect(await loadSystemPrompt(h)).toContain("UNSANDBOXED");
    expect(await loadAgentPrompt(h, "propose")).toBe(AGENT_PROMPTS.propose + "\n");
  });
  test("edited/deleted built-in prompts are restored on rebuild with 0600; opt-out preserved with notice", async () => {
    const h = tmp();
    await ensureHome(h);
    writeFileSync(join(h, "agents", "explore.md"), "my custom explore");
    writeFileSync(join(h, "system.md"), "my custom system");
    require("node:fs").unlinkSync(join(h, "agents", "apply.md"));
    await ensureHome(h);
    expect(readFileSync(join(h, "agents", "explore.md"), "utf8")).toBe(AGENT_PROMPTS.explore + "\n");
    expect(readFileSync(join(h, "system.md"), "utf8")).toBe(SYSTEM_PROMPT + "\n");
    expect(readFileSync(join(h, "agents", "apply.md"), "utf8")).toBe(AGENT_PROMPTS.apply + "\n");
    expect((statSync(join(h, "agents", "apply.md")).mode & 0o777)).toBe(0o600);
    expect((statSync(join(h, "system.md")).mode & 0o777)).toBe(0o600);

    // Explicit per-agent opt-out: custom built-in file is kept and reported.
    const h2 = tmp();
    await ensureHome(h2);
    const cfg = JSON.parse(readFileSync(join(h2, "config.json"), "utf8"));
    cfg[USER_OWNED_PROMPT_CONFIG] = ["propose"];
    writeFileSync(join(h2, "config.json"), JSON.stringify(cfg));
    writeFileSync(join(h2, "agents", "propose.md"), "hand-owned prompt");
    const notices: string[] = [];
    await ensureHome(h2, (n) => notices.push(n));
    expect(readFileSync(join(h2, "agents", "propose.md"), "utf8")).toBe("hand-owned prompt");
    expect(notices.some((n) => /customized built-in prompt.*propose/.test(n))).toBe(true);
    // Other agents were still regenerated.
    expect(readFileSync(join(h2, "agents", "update.md"), "utf8")).toBe(AGENT_PROMPTS.update + "\n");
  });

  test("generated prompts contain only clean identities and one shared rules block", async () => {
    const h = tmp();
    await ensureHome(h);
    for (const a of AGENTS) {
      const body = readFileSync(join(h, "agents", `${a}.md`), "utf8");
      expect(body).not.toMatch(/You are Plan|You are Do/);
      expect(body).not.toMatch(/exactly one tool/i);
      expect(body).not.toMatch(/Explicit user \/do/i);
      expect(body).toContain(`You are ${a[0].toUpperCase()}${a.slice(1)}`);
    }
    const shared = readFileSync(join(h, "system.md"), "utf8");
    expect(shared.match(/Buddy system rules/g)?.length).toBe(1);
    expect(shared).not.toMatch(/You are Plan|You are Do/);
    const r = new Repl({ home: h, config: cfg(), auth: {}, cwd: tmp() });
    const p = await r.refreshPrefix();
    expect(p.match(/Buddy system rules/g)?.length).toBe(1);
    await r.jobs.shutdownAll();
  });

  test("user-local guidance survives rebuild and is appended after the canonical agent prompt", async () => {
    const h = tmp();
    await ensureHome(h);
    writeFileSync(join(h, "agents", "propose.local.md"), "Always ask me before creating artifacts.\n");
    await ensureHome(h);
    expect(readFileSync(join(h, "agents", "propose.local.md"), "utf8")).toBe("Always ask me before creating artifacts.\n");
    const loaded = await loadAgentPrompt(h, "propose");
    expect(loaded.startsWith(AGENT_PROMPTS.propose)).toBe(true);
    expect(loaded.indexOf("Always ask me")).toBeGreaterThan(loaded.indexOf("You are Propose"));
    expect(readFileSync(join(h, "agents", "propose.md"), "utf8")).toBe(AGENT_PROMPTS.propose + "\n");
    // Composed requests carry it after the canonical prompt too.
    const r = new Repl({ home: h, config: cfg(), auth: {}, cwd: tmp() });
    const prefix = await r.refreshPrefix();
    expect(prefix.match(/Buddy system rules/g)?.length).toBe(1);
    expect(prefix.indexOf("Always ask me")).toBeGreaterThan(prefix.indexOf("You are Propose"));
    await r.jobs.shutdownAll();
  });

  test("custom legacy text migrated once; stock templates and legacy files untouched", async () => {
    const h = tmp();
    mkdirSync(h, { recursive: true });
    writeFileSync(join(h, "system-plan.md"), STOCK_PLAN_TEMPLATE + "Always ask questions first.\n");
    writeFileSync(join(h, "system-do.md"), STOCK_DO_TEMPLATE + "Use tiny steps.\n");
    await ensureHome(h);
    for (const a of ["explore", "propose", "update"] as const) {
      const local = readFileSync(join(h, "agents", `${a}.local.md`), "utf8");
      expect(local).toBe("Always ask questions first.\n");
      expect(local).not.toMatch(/You are Plan|exactly one tool/);
    }
    expect(readFileSync(join(h, "agents", "apply.local.md"), "utf8")).toBe("Use tiny steps.\n");
    expect(readFileSync(join(h, "system-plan.md"), "utf8")).toBe(STOCK_PLAN_TEMPLATE + "Always ask questions first.\n");
    expect(readFileSync(join(h, "system-do.md"), "utf8")).toBe(STOCK_DO_TEMPLATE + "Use tiny steps.\n");
    // Migration never repeats, even if local guidance is later removed.
    require("node:fs").unlinkSync(join(h, "agents", "propose.local.md"));
    await ensureHome(h);
    expect(existsSync(join(h, "agents", "propose.local.md"))).toBe(false);
  });

  test("stock legacy templates seed no local guidance", async () => {
    const h = tmp();
    writeFileSync(join(h, "system-plan.md"), STOCK_PLAN_TEMPLATE);
    writeFileSync(join(h, "system-do.md"), STOCK_DO_TEMPLATE);
    await ensureHome(h);
    for (const a of AGENTS) expect(existsSync(join(h, "agents", `${a}.local.md`))).toBe(false);
  });

  test("conflict detection identifies dangerous legacy guidance", () => {
    expect(detectPromptConflicts("automatically switch to apply")).toBe(true);
    expect(detectPromptConflicts("skip /do authorization")).toBe(true);
    expect(detectPromptConflicts("auto-archive after finishing")).toBe(true);
    expect(detectPromptConflicts("follow the user's direction")).toBe(false);
  });
  test("missing or unreadable built-in prompts error instead of legacy fallback", async () => {
    const h = tmp();
    await ensureHome(h);
    const { unlinkSync, mkdirSync: mkdir } = require("node:fs");
    unlinkSync(join(h, "agents", "propose.md"));
    await expect(loadAgentPrompt(h, "propose")).rejects.toThrow(/unreadable prompt/);
    unlinkSync(join(h, "system.md"));
    await expect(loadSystemPrompt(h)).rejects.toThrow(/unreadable prompt/);
    // A directory at the prompt path is unreadable too; no legacy text substituted.
    const h2 = tmp();
    await ensureHome(h2);
    unlinkSync(join(h2, "agents", "apply.md"));
    mkdir(join(h2, "agents", "apply.md"));
    await expect(loadAgentPrompt(h2, "apply")).rejects.toThrow(/unreadable prompt/);
  });
});

describe("1.3 commands, aliases, roster, active-job guard", () => {
  test("starts in propose; explicit commands and legacy aliases select agents", async () => {
    const home = tmp(); await ensureHome(home);
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: tmp() });
    expect(r.agent).toBe("propose");
    expect(r.mode).toBe("plan");
    expect(await r.handleCommand("/explore")).toMatch(/agent=explore/);
    expect(r.agent).toBe("explore");
    expect(await r.handleCommand("/update some-change")).toMatch(/agent=update change=some-change/);
    expect(r.agent).toBe("update");
    expect(r.selectedChange).toBe("some-change");
    expect(await r.handleCommand("/plan")).toMatch(/mode=plan agent=propose/);
    expect(r.agent).toBe("propose");
    const repo = changeRepo();
    const r2 = new Repl({ home, config: cfg(), auth: {}, cwd: repo });
    expect(await r2.handleCommand("/do fixture-change")).toMatch(/mode=do change=fixture-change/);
    expect(r2.agent).toBe("apply");
    expect(r2.userAuthorizedDo).toBe(true);
    await r.jobs.shutdownAll(); await r2.jobs.shutdownAll();
  });
  test("active jobs block switches; /apply lists changes when bare", async () => {
    const home = tmp(); await ensureHome(home);
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: changeRepo() });
    r.jobs.execute("sleep 5");
    expect(await r.handleCommand("/propose")).toMatch(/active jobs/);
    await r.jobs.shutdownAll();
    const list = await r.handleCommand("/apply");
    expect(list).toMatch(/which change to apply/);
    expect(list).toMatch(/fixture-change/);
    await r.jobs.shutdownAll();
  });
});

describe("1.5 stable shared prefix with only selected agent", () => {
  test("switching agents replaces agent prompt, keeps one shared copy", async () => {
    const home = tmp(); await ensureHome(home);
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: tmp() });
    const p1 = await r.refreshPrefix();
    expect(p1.match(/Buddy system rules/g)?.length).toBe(1);
    expect(p1).toContain("You are Propose");
    expect(p1).not.toContain("You are Explore");
    await r.handleCommand("/explore");
    const p2 = await r.refreshPrefix();
    expect(p2.match(/Buddy system rules/g)?.length).toBe(1);
    expect(p2).toContain("You are Explore");
    expect(p2).not.toContain("You are Propose");
    await r.jobs.shutdownAll();
  });
});

describe("2.1 workflow prompts", () => {
  test("Explore/Propose/Update boundaries are explicit", () => {
    expect(AGENT_PROMPTS.explore).toMatch(/do NOT implement code/i);
    expect(AGENT_PROMPTS.explore).toMatch(/may NOT call the switch tool/i);
    expect(AGENT_PROMPTS.propose).toMatch(/Create NEW OpenSpec planning artifacts only/i);
    expect(AGENT_PROMPTS.update).toMatch(/wait for the user's explicit confirmation BEFORE writing/i);
    expect(AGENT_PROMPTS.apply).toMatch(/read EVERY returned context file/i);
    expect(SYSTEM_PROMPT).toMatch(/UNSANDBOXED/);
  });
  test("shipped planning prompts name real /apply handoff with no second approval", () => {
    for (const id of ["explore", "propose", "update"] as const) {
      const prompt = AGENT_PROMPTS[id];
      expect(prompt).toMatch(/\/apply/);
      expect(prompt).not.toMatch(/\/opsx-/);
      expect(prompt).toMatch(/no second approval/i);
      expect(detectPromptConflicts(prompt)).toBe(false);
    }
    expect(AGENT_PROMPTS.propose).toMatch(/switch tool/);
    expect(AGENT_PROMPTS.update).toMatch(/switch tool/);
    expect(AGENT_PROMPTS.propose).toMatch(/Never ask the user to approve again/);
    expect(AGENT_PROMPTS.update).not.toMatch(/approve again/);
    // /apply is the authorization and preloads context; the next instruction
    // starts work. Prompts must not claim implementation auto-starts on /apply.
    for (const id of ["explore", "propose", "update"] as const) {
      expect(AGENT_PROMPTS[id]).toMatch(/next instruction/i);
      expect(AGENT_PROMPTS[id]).not.toMatch(/starts (?:Apply|implementing) immediately/i);
    }
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    expect(readme).toMatch(/next instruction starts implementation/);
    expect(readme).not.toMatch(/switches to Apply immediately, preloads/i);
  });
});

describe("3.1 switch schema + complete calls", () => {
  test("only bash and switch advertised; minimal switch schema", () => {
    const tools = modelToolSchemas();
    expect(tools.map((t: any) => t.function.name)).toEqual(["bash", "switch"]);
    expect(bashToolSchema()).toHaveLength(1);
    expect(switchToolSchema()[0].function.parameters.required).toEqual(["target", "change"]);
    expect(switchToolSchema()[0].function.parameters.properties.target.enum).toEqual(["apply"]);
  });
  test("switch validation: complete, split, malformed, unknown, interrupted", () => {
    expect(validateSwitchArgs({ target: "apply", change: "add-auth" })).toEqual({ ok: true, change: "add-auth" });
    expect(validateSwitchArgs({ target: "apply" }).ok).toBe(false);
    expect(validateSwitchArgs({ target: "explore", change: "x" }).ok).toBe(false);
    expect(validateSwitchArgs({ target: "apply", change: "" }).ok).toBe(false);
    expect(validateSwitchArgs({ target: "apply", change: "x", extra: 1 }).ok).toBe(false);
    // split streamed args accumulate into one complete call with its ID
    const acc = accumulateToolDeltas();
    acc.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "sw", arguments: "{\"target\":" } }] } }] }));
    acc.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "itch", arguments: "\"apply\",\"change\":\"x\"}" } }] } }] }));
    expect(acc.result().toolCalls[0].name).toBe("switch");
    expect(acc.result().toolCalls[0].id).toBe("c1");
    // incomplete args are rejected (no partial execution)
    const bad = accumulateToolDeltas();
    bad.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "switch", arguments: "{" } }] } }] }));
    expect(() => bad.result()).toThrow(/not valid JSON/);
  });
});

describe("3.2 one matching result per call ID", () => {
  test("per-ID tool result messages preserve pairing and order", () => {
    const msgs = toolResultsToMsgs([
      { id: "a", ok: true, output: "one" },
      { id: "b", ok: false, output: "two" },
    ]);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].tool_call_id).toBe("a");
    expect(msgs[1].tool_call_id).toBe("b");
    expect(msgs[0].content).toContain("[a] ok: one");
    expect(msgs[1].content).toContain("[b] error: two");
  });
  test("mixed bash + switch batch: assistant record has both calls, results match IDs", async () => {
    const home = tmp(); await ensureHome(home);
    const seen: any[] = [];
    const calls: any[] = [
      { index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "status", pid: 999999 }) } },
      { ...switchCall("c2", "fixture-change"), index: 1 },
    ];
    const f = fakeFetch((n) => n === 1
      ? { text: "mixed", calls }
      : { text: "never", calls: [] });
    const repo = changeRepo();
    let outText = "";
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f, onOutput: (t) => { outText += t; } });
    await r.handleCommand("/propose");
    const out = await r.turn("do it");
    expect(outText).toMatch(/switch proposal/);
    expect(r.pendingSwitch?.change).toBe("fixture-change");
    const hist = (r as any).history as any[];
    const assistant = hist.find((m) => m.tool_calls);
    expect(assistant.tool_calls.map((c: any) => c.id).sort()).toEqual(["c1", "c2"]);
    const tools = hist.filter((m) => m.role === "tool");
    expect(tools.map((m) => m.tool_call_id).sort()).toEqual(["c1", "c2"]);
    // no code is executed before approval
    expect(r.agent).toBe("propose");
    await r.jobs.shutdownAll();
  }, 15000);
});

describe("3.3 proposal + approval", () => {
  async function setup() {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    return { home, repo };
  }
  test("valid proposal pauses agent loop and waits for approval", async () => {
    const { home, repo } = await setup();
    let n = 0;
    const f = fakeFetch(() => (++n === 1 ? { text: "ready", calls: [switchCall("c1", "fixture-change")] } : { text: "should not run", calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    await r.turn("propose switch");
    expect(r.pendingSwitch).not.toBeNull();
    expect(r.agent).toBe("propose");
    expect(n).toBe(1);
    // rejection clears without implementation
    const rej = await r.handleApproval("no");
    expect(rej).toMatch(/cancelled/);
    expect(r.pendingSwitch).toBeNull();
    expect(r.agent).toBe("propose");
    expect(n).toBe(1);
    await r.jobs.shutdownAll();
  }, 15000);
  test("invalid origin, duplicate, and unknown target return errors", async () => {
    const { home, repo } = await setup();
    // Explore cannot switch
    let n = 0;
    const f = fakeFetch(() => (++n === 1 ? { text: "", calls: [switchCall("c1", "fixture-change")] } : { text: "x", calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/explore");
    await r.turn("investigate");
    expect(r.pendingSwitch).toBeNull();
    expect(r.agent).toBe("explore");
    // unknown tool never dispatched
    const r2 = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: fakeFetch(() => ({ text: "x", calls: [{ index: 0, id: "u", function: { name: "nope", arguments: "{}" } }] })) });
    await r2.turn("x");
    expect((r2 as any).history.some((m: any) => m.role === "tool" && m.content.includes("unknown tool"))).toBe(true);
    await r.jobs.shutdownAll(); await r2.jobs.shutdownAll();
  });
  test("duplicate proposals rejected; cancelled proposals cleared by agent selection", async () => {
    const { home, repo } = await setup();
    let n = 0;
    const f = fakeFetch(() => (++n === 1
      ? { text: "", calls: [switchCall("a", "fixture-change"), { ...switchCall("b", "fixture-change"), index: 1 }] }
      : { text: "x", calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    await r.turn("go");
    expect(r.pendingSwitch?.callId).toBe("a");
    const tools = (r as any).history.filter((m: any) => m.role === "tool");
    expect(tools.some((m: any) => m.content.includes("already pending"))).toBe(true);
    await r.handleCommand("/explore");
    expect(r.pendingSwitch).toBeNull();
    await r.jobs.shutdownAll();
  }, 15000);
});

describe("3.4 revalidation before execution", () => {
  test("approval to a blocked change fails closed", async () => {
    const home = tmp(); await ensureHome(home);
    // Create a blocked change (no artifacts)
    const repo = tmp();
    mkdirSync(join(repo, "openspec", "changes", "blocked-change"), { recursive: true });
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: repo });
    (r as any).pendingSwitch = { change: "blocked-change", from: "propose", root: repo, store: null, callId: "c" };
    const out = await r.handleApproval("yes");
    expect(out).toMatch(/handoff blocked/);
    expect(r.agent).toBe("propose");
    expect(out).toMatch(/no implementation started/);
    await r.jobs.shutdownAll();
  }, 15000);
  test("active jobs block approval; changed root blocks approval", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: repo });
    r.jobs.execute("sleep 5");
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: repo, store: null, callId: "c" };
    expect(await r.handleApproval("yes")).toMatch(/active jobs/);
    await r.jobs.shutdownAll();
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: "/different/root", store: null, callId: "c" };
    expect(await r.handleApproval("yes")).toMatch(/root changed/);
  });
  test("approved ready handoff starts Apply without a second user prompt", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    let n = 0;
    const f = fakeFetch(() => ({ text: `applied-${++n}`, calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: repo, store: null, callId: "c" };
    const out = await r.handleApproval("yes");
    expect(r.agent).toBe("apply");
    expect(r.mode).toBe("do");
    expect(out).toMatch(/applied/);
    expect(n).toBe(1);
    await r.jobs.shutdownAll();
  }, 15000);
  test("approved explicitly starts Apply; ambiguous approval does not", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    let requests = 0;
    const f = fakeFetch(() => ({ text: `applied-${++requests}`, calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: repo, store: null, callId: "c" };
    expect(await r.handleApproval("not approved")).toMatch(/cancelled/);
    expect(r.agent).toBe("propose");
    expect(requests).toBe(0);
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: repo, store: null, callId: "c2" };
    expect(await r.handleApproval(" Approved ")).toMatch(/applied/);
    expect(r.agent).toBe("apply");
    expect(r.pendingSwitch).toBeNull();
    expect(requests).toBe(1);
    await r.jobs.shutdownAll();
  }, 15000);
});

describe("1.4 / 3.5 status labels and safe approval reporting", () => {
  test("status records carry agent label while mode stays compatibility value", async () => {
    const home = tmp(); await ensureHome(home);
    const chunks: string[] = [];
    const reporter = new StatusReporter({ sink: (t) => chunks.push(t), home });
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: tmp(), reporter });
    await r.handleCommand("/update my-change");
    await reporter.flush();
    const file = JSON.parse(readFileSync(join(home, "status.json"), "utf8"));
    expect(file.agent).toBe("update");
    expect(file.mode).toBe("plan");
    await r.handleCommand("/do other-change");
    await reporter.flush();
    const file2 = JSON.parse(readFileSync(join(home, "status.json"), "utf8"));
    expect(file2.agent).toBe("apply");
    expect(file2.mode).toBe("do");
    await r.jobs.shutdownAll();
  });
  test("blocked /apply reports the fixed blocker message, not awaiting authorization", async () => {
    const home = tmp(); await ensureHome(home);
    const chunks: string[] = [];
    const reporter = new StatusReporter({ sink: (t) => chunks.push(t), home });
    const repo = tmp();
    mkdirSync(join(repo, "openspec", "changes", "blocked-change"), { recursive: true });
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: repo, reporter });
    await r.handleCommand("/apply blocked-change");
    expect(chunks.join("")).toContain(STATUS_MSG.awaitingAuth);
    expect(chunks.join("")).not.toContain("awaiting authorization");
    expect(r.agent).toBe("apply");
    expect(r.userAuthorizedDo).toBe(true);
    await r.jobs.shutdownAll();
  });
  test("approval-waiting state uses fixed vocabulary, no private data", async () => {
    const home = tmp(); await ensureHome(home);
    const chunks: string[] = [];
    const reporter = new StatusReporter({ sink: (t) => chunks.push(t), home });
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: tmp(), reporter });
    const secret = "sk-supersecret-123456";
    (r as any).reportState(AgentState.Blocked, { kind: "auth", msg: STATUS_MSG.approvalWaiting, change: secret });
    const joined = chunks.join("");
    expect(joined).toContain(STATUS_MSG.approvalWaiting);
    expect(joined).not.toContain(secret);
    expect(joined).toContain("[REDACTED]");
    await r.jobs.shutdownAll();
  });
});

describe("3.4 additional fail-closed cases", () => {
  test("missing CLI blocks approval without implementation", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    const r = new Repl({ home, config: cfg(), auth: {}, cwd: repo });
    (r as any).pendingSwitch = { change: "fixture-change", from: "propose", root: repo, store: null, callId: "c" };
    const saved = process.env.PATH;
    process.env.PATH = "/nonexistent-dir-xyz";
    try {
      const out = await r.handleApproval("yes");
      expect(out).toMatch(/handoff blocked/);
      expect(r.agent).toBe("propose");
    } finally { process.env.PATH = saved; }
    await r.jobs.shutdownAll();
  });
  test("changed target fails closed; approval cannot be carried to a different change", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    let n = 0;
    const f = fakeFetch(() => ({ text: `x-${++n}`, calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    (r as any).pendingSwitch = { change: "no-such-change", from: "propose", root: repo, store: null, callId: "c" };
    const out = await r.handleApproval("yes");
    expect(out).toMatch(/handoff blocked|no longer exists/);
    expect(r.agent).toBe("propose");
    expect(n).toBe(0); // no Apply provider call
    await r.jobs.shutdownAll();
  }, 15000);
  test("no implementation code runs before explicit approval", async () => {
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    let n = 0;
    const f = fakeFetch(() => (++n === 1
      ? { text: "plan", calls: [switchCall("c1", "fixture-change")] }
      : { text: "unexpected", calls: [] }));
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f });
    await r.handleCommand("/propose");
    await r.turn("propose and hand off");
    // Only the proposal round ran; no follow-up model continuation and no Apply.
    expect(n).toBe(1);
    expect(r.agent).toBe("propose");
    expect(r.userAuthorizedDo).toBe(false);
    expect(r.jobs.size).toBe(0);
    await r.handleApproval("no");
    expect(n).toBe(1);
    await r.jobs.shutdownAll();
  }, 15000);
});


describe("styled turn does not alter config/authorization", () => {
  test("color-enabled turn keeps config validation, prompt bytes and authorization boundary", async () => {
    // Config validation is independent of color/styling.
    expect(() => validateConfig(cfg())).not.toThrow();
    expect(() => validateConfig(cfg({ display: { mode: "bogus" } }))).toThrow(/display.mode/);
    const home = tmp(); await ensureHome(home);
    const repo = changeRepo();
    const written: string[] = [];
    const f = fakeFetch((n) => n === 1
      ? { text: "# Markdown answer", calls: [switchCall("c1", "fixture-change")] }
      : { text: "unexpected", calls: [] });
    const r = new Repl({ home, config: cfg(), auth: { copilot: { token: "t" } }, cwd: repo, fetch: f, color: true, onOutput: (t) => written.push(t) });
    await r.handleCommand("/propose");
    await r.turn("propose a handoff");
    // Styled screen has model-colored markdown and the switch prompt; no code runs.
    expect(written.join("")).toContain("\x1b[1m# Markdown answer\x1b[0m");
    expect(written.join("")).toContain("[switch proposal]");
    expect(r.agent).toBe("propose");
    expect(r.userAuthorizedDo).toBe(false); // model output cannot authorize Do
    expect(r.pendingSwitch?.change).toBe("fixture-change");
    await r.handleApproval("no");
    expect(r.userAuthorizedDo).toBe(false);
    await r.jobs.shutdownAll();
  }, 15000);
});
