// Reproducible micro-benchmark: tool launch, prefix serialization, and local
// agent-switch latency compared against the prior Plan/Do single-tool baseline.
// Run: bun scripts/benchmark.ts. No provider calls; local harness only.
import { JobManager } from "../src/jobs.js";
import { buildPrefix, estimateMessages } from "../src/conversation.js";
import { bashToolSchema, modelToolSchemas } from "../src/providers.js";
import {
  AGENT_PROMPTS, SYSTEM_PROMPT, agentConfig, DEFAULT_CONFIG,
} from "../src/config.js";
import { Repl } from "../src/repl.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const runs = Number(process.env.BUDDY_BENCH_RUNS ?? 5);
const logDir = `${import.meta.dir}/../.bench-logs-${Date.now()}`;
const j = new JobManager(logDir);
const lat: number[] = [];
for (let i = 0; i < runs; i++) {
  const t0 = performance.now();
  const r = j.execute("echo hi");
  lat.push(performance.now() - t0);
  await new Promise((res) => setTimeout(res, 150));
  await j.read(r.pid).catch(() => {});
  await j.cancel(r.pid).catch(() => {});
}
lat.sort((a, b) => a - b);

// Baseline: one mode prompt + bash only (the prior Plan/Do setup).
const basePrefix = buildPrefix("plan prompt", ["AGENTS.md rules"], "- demo: d [p]");
const baseTools = bashToolSchema();
// OPSX: one stable shared prefix + selected agent prompt; bash + switch tools.
const opsxPrefix = buildPrefix(`${SYSTEM_PROMPT}\n\n---\n\n${AGENT_PROMPTS.propose}`, ["AGENTS.md rules"], "- demo: d [p]");
const opsxTools = modelToolSchemas();
const serialize = (prefix: string, tools: unknown[]) => Buffer.byteLength(JSON.stringify({
  model: "m", messages: [{ role: "system", content: prefix }], tools, tool_choice: "auto", stream: true,
}));

// Measure local agent switch (Propose -> Explore -> Propose) with no provider
// calls: command handling + fresh prefix composition + roster injection.
const home = mkdtempSync(join(tmpdir(), "buddy-bench-home-"));
const { ensureHome } = await import("../src/config.js");
await ensureHome(home);
const repl = new Repl({ home, config: DEFAULT_CONFIG, auth: {}, cwd: process.cwd() });
const switchLat: number[] = [];
for (let i = 0; i < runs; i++) {
  const to = i % 2 === 0 ? "/explore" : "/propose";
  const t0 = performance.now();
  await repl.handleCommand(to);
  await repl.refreshPrefix();
  switchLat.push(performance.now() - t0);
}
switchLat.sort((a, b) => a - b);
await repl.jobs.shutdownAll();

const p50 = (xs: number[]) => xs[Math.floor(xs.length / 2)] ?? 0;
console.log(JSON.stringify({
  platform: process.platform, bun: process.version, runs,
  toolLaunchMs: { p50: p50(lat), max: lat[lat.length - 1] },
  agentSwitchMs: { p50: p50(switchLat), max: switchLat[switchLat.length - 1] },
  rssBytes: process.memoryUsage().rss,
  baseline: {
    prefixEstimatedTokens: estimateMessages([{ role: "system", content: basePrefix }]),
    toolCount: baseTools.length,
    serializedRequestBytes: serialize(basePrefix, baseTools),
    providerRequestsPerTurn: "1+ (agentic loop; unchanged)",
  },
  opsxAgents: {
    prefixEstimatedTokens: estimateMessages([{ role: "system", content: opsxPrefix }]),
    toolCount: opsxTools.length,
    serializedRequestBytes: serialize(opsxPrefix, opsxTools),
    providerRequestsPerTurn: "1+ (agentic loop; switches add no provider call)",
  },
  note: "Measurements are local estimates on identical fixtures; provider-reported input tokens and real request counts require provider fixtures. Stable prefix may help caching where supported; no fixed savings claimed.",
}, null, 2));
await j.shutdownAll();
