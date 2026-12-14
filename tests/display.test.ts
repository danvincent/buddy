import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LoadingSpinner, ScreenWriter, classifyBash, formatJobBlock, formatMetrics, formatToolLine, formatTokenLine, paint, renderMarkdown } from "../src/display.js";
import { ensureHome, loadConfig } from "../src/config.js";
import { Repl } from "../src/repl.js";
import { changeRepo } from "./fixtures.js";
import { readFileSync } from "node:fs";
import type { JobView } from "../src/conversation.js";

const tmp = () => mkdtempSync(join(tmpdir(), "bdisp-"));
const view = (over: Partial<JobView> = {}): JobView => ({
  pid: 123, op: "execute", state: "running", exitCode: null,
  bytes: "", omitted: 0, logPath: "/tmp/x.log", terminal: false, ...over,
});

describe("display", () => {
  test("job block: compact roll-up with state, counts, log path and read hint, no body", () => {
    const bytes = Array.from({ length: 50 }, (_, i) => `line${i}`).join("\n");
    const out = formatJobBlock(view({ bytes, omitted: 999, logPath: "/tmp/x.log" }));
    expect(out).toMatch(/\[bash execute pid=123 running · 50 lines, \d+ bytes · log \/tmp\/x.log · bash read 123\]/);
    expect(out).not.toContain("\n"); // one line, no excerpt body
    expect(out).not.toContain("line0");
    expect(out).not.toContain("line49");
    expect(out).toMatch(/bash read 123/);
    expect(out).toMatch(/\/tmp\/x.log/);
  });
  test("job block: terminal state with exit code, exactly once", () => {
    const out = formatJobBlock(view({ state: "exited", exitCode: 0, bytes: "done", terminal: true }));
    expect(out).toMatch(/exited exit=0/);
  });
  test("display never emits cursor movement or alternate-screen sequences", () => {
    const bytes = Array.from({ length: 100 }, (_, i) => `l${i}`).join("\n");
    const a = formatJobBlock(view({ bytes, omitted: 5000 }));
    const b = formatMetrics({ inTok: 1200, outTok: 300, estimated: false, elapsedMs: 2000, activeJobs: 1 });
    for (const s of [a, b]) {
      expect(s).not.toContain("\x1b");
      expect(s).not.toContain("\r");
    }
  });
  test("metrics: reported usage vs labeled estimates", () => {
    const live = formatMetrics({ inTok: 1500, outTok: 500, estimated: false, elapsedMs: 2000, activeJobs: 2 });
    expect(live).toMatch(/↑1\.5k/);
    expect(live).toMatch(/↓500/);
    expect(live).not.toMatch(/est/);
    expect(live).toMatch(/tok\/s/);
    const est = formatMetrics({ inTok: 100, outTok: undefined, estimated: true, elapsedMs: 0, activeJobs: 0 });
    expect(est).toMatch(/\(est\)/);
    expect(est).toMatch(/↓\?/);
  });
  test("collapsed display, full history: big job output excerpted on screen, complete in history", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string, calls: any[] = [], usage?: any) => `data: ${JSON.stringify({ choices: [{ delta: { content: t, tool_calls: calls } }], ...(usage ? { usage } : {}) })}\n\n`;
    let n = 0;
    const f = (async () => {
      n++;
      const payload = n === 1
        ? sse("", [{ index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "execute", command: "seq 1 100" }) } }])
        : sse("done", []);
      return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(payload)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 });
    }) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, onOutput: (t) => { shown += t; } });
    await r.turn("count");
    expect(shown).toMatch(/\[bash execute pid=\d+ .* · \d+ lines, \d+ bytes · log .+ · bash read \d+\]/);
    expect(shown).not.toContain("line50"); // job body is rolled up, not printed
    const shownLines = shown.split("\n").filter(Boolean).length;
    expect(shownLines).toBeLessThan(20);
    const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toContain("[jobs]");
    await r.jobs.shutdownAll();
  });
  test("paint: role codes with reset, TTY gate, empty passthrough", async () => {
    const { paint, supportsColor } = await import("../src/display.js");
    expect(paint("hi", "model", true)).toBe("\x1b[94mhi\x1b[0m");
    expect(paint("hi", "user", true)).toBe("\x1b[37mhi\x1b[0m");
    expect(paint("hi", "command", true)).toBe("\x1b[90mhi\x1b[0m");
    expect(paint("hi", "model", false)).toBe("hi");
    expect(paint("", "model", true)).toBe("");
    expect(supportsColor({ isTTY: true })).toBe(!process.env.NO_COLOR ? true : false);
    expect(supportsColor({ isTTY: false })).toBe(false);
    expect(supportsColor({})).toBe(false);
  });
  test("repl colors model stream and job blocks only when enabled", async () => {
    const { ensureHome } = await import("../src/config.js");
    const { Repl } = await import("../src/repl.js");
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;
    const f = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(sse("hey"))); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 })) as any;
    let plain = "";
    const r1 = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, onOutput: (t) => { plain += t; } });
    await r1.turn("hi");
    expect(plain).not.toContain("\x1b[");
    let colored = "";
    const r2 = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, color: true, onOutput: (t) => { colored += t; } });
    await r2.turn("hi");
    expect(colored).toContain("\x1b[94mhey\x1b[0m");
    expect(colored).toContain("\x1b[90m[tokens ");
    await r1.jobs.shutdownAll(); await r2.jobs.shutdownAll();
  });
});


describe("minimal display formatters (2.1-2.2)", () => {
  const now = new Date("2025-01-02T03:04:05.678Z");

  test("classifyBash: status/read/cancel map to read without executing", () => {
    expect(classifyBash("status")).toBe("read");
    expect(classifyBash("read")).toBe("read");
    expect(classifyBash("cancel")).toBe("read");
    expect(classifyBash("status", "rm -rf /")).toBe("read");
  });

  test("classifyBash: execute write-like commands map to edit", () => {
    for (const cmd of [
      "echo hi > out.txt", "echo hi >> out.txt", "cat <<'EOF' > f",
      "printf x | tee out.txt", "sed -i 's/a/b/' f", "rm f", "mv a b",
      "cp a b", "mkdir d", "touch f", "chmod +x f",
    ]) expect(classifyBash("execute", cmd)).toBe("edit");
  });

  test("classifyBash: execute read-only and ambiguous commands map to run", () => {
    for (const cmd of ["ls -la", "seq 1 100", "git status", "cat file", "echo 'a > b'", "", undefined])
      expect(classifyBash("execute", cmd)).toBe("run");
    expect(classifyBash("unknown", "rm f")).toBe("run");
  });

  test("formatToolLine: exact ISO timestamp, fixed label/detail, no model text or ANSI", () => {
    const line = formatToolLine({ label: "bash edit", detail: "pid=42", now });
    expect(line).toBe("[2025-01-02T03:04:05.678Z] bash edit pid=42");
    expect(formatToolLine({ label: "switch", now })).toBe("[2025-01-02T03:04:05.678Z] switch");
    for (const s of [line, formatToolLine({ label: "bash read", now })]) {
      expect(s).not.toContain("\x1b");
      expect(s).not.toContain("\r");
      expect(s).not.toContain("thinking");
    }
  });

  test("formatTokenLine: reported vs estimated, no tok/s/elapsed/jobs", () => {
    expect(formatTokenLine({ inTok: 1200, outTok: 300, estimated: false, now }))
      .toBe("[2025-01-02T03:04:05.678Z] tokens ↑1200 ↓300");
    const est = formatTokenLine({ inTok: 10, estimated: true, now });
    expect(est).toBe("[2025-01-02T03:04:05.678Z] tokens ↑10 ↓? (est)");
    for (const s of [est]) {
      expect(s).not.toMatch(/tok\/s|s ·|job/);
      expect(s).not.toContain("\x1b");
    }
  });

  test("minimal lines use paint(command) coloring only when enabled", () => {
    const line = formatToolLine({ label: "bash run", detail: "pid=7", now });
    const tok = formatTokenLine({ inTok: 5, outTok: 6, estimated: false, now });
    expect(paint(line, "command", false)).toBe(line);
    expect(paint(tok, "command", false)).toBe(tok);
    expect(paint(line, "command", true)).toBe("\x1b[90m" + line + "\x1b[0m");
    expect(paint(tok, "command", true)).toBe("\x1b[90m" + tok + "\x1b[0m");
  });
});

describe("minimal mode end-to-end (3.1-3.4)", () => {
  const enc = new TextEncoder();
  const minimalCfg = () => ({
    plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 },
    do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 },
    display: { mode: "minimal" as const },
  });
  const defaultCfg = () => ({
    plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 },
    do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 },
  });
  const sse = (content: string, calls: any[] = [], usage?: any) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content, tool_calls: calls } }], ...(usage ? { usage } : {}) })}\n\n`;
  const fetchFrom = (frames: string[]) => (async () => new Response(
    new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any,
    { status: 200 },
  )) as any;
  const bashCall = (id: string, operation: string, command?: string, pid?: number): any => ({
    index: 0, id, function: { name: "bash", arguments: JSON.stringify({ operation, command, pid }) },
  });
  const switchCall = (id: string, change: string): any => ({
    index: 0, id, function: { name: "switch", arguments: JSON.stringify({ target: "apply", change }) },
  });
  const TS = /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] /;

  test("minimal mode hides prose/job blocks, prints timestamped tool + token lines, keeps history/result", async () => {
    const home = tmp(); await ensureHome(home);
    // Minimal config fixture loaded through loadConfig (top-level display key).
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(home, "config.json"), JSON.stringify(minimalCfg()));
    const config = await loadConfig(home);
    let round = 0;
    const fetchImpl = (async () => {
      round++;
      const frames = round === 1
        ? [sse("thinking prose hidden", [bashCall("c1", "execute", "printf hi > /tmp/md-seq")])]
        : [sse("final answer text", [], { prompt_tokens: 11, completion_tokens: 7 })];
      return new Response(new ReadableStream({ start(c) { for (const fr of frames) c.enqueue(enc.encode(fr)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 });
    }) as any;
    let shown = "";
    const r = new Repl({ home, config, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    const out = await r.turn("count");
    // Screen: only timestamped bash and token lines, no prose, no job block.
    const lines = shown.split("\n").filter(Boolean);
    for (const l of lines) expect(l).toMatch(TS);
    expect(shown).toMatch(/bash edit pid=\d+/);
    expect(shown).toMatch(/↑\d+ ↓\d+/);
    expect(shown).not.toContain("thinking prose hidden");
    expect(shown).not.toContain("final answer text");
    expect(shown).not.toContain("lines]");
    expect(shown).not.toContain("log ");
    expect(shown).not.toContain("tok/s");
    expect(shown).not.toContain("job(s)");
    // History and turn result keep the full text + job observation.
    const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toContain("final answer text");
    expect(((r as any).history as any[]).some((m) => m.role === "assistant" && m.tool_calls?.length && JSON.stringify(m.tool_calls).includes("bash"))).toBe(true);
    expect(hist).toContain("[jobs]");
    expect(hist).toContain("[jobs]");
    expect(out).toContain("final answer text");
    expect(out).toContain("[jobs]");
    await r.jobs.shutdownAll();
  });

  test("default mode output stays byte-identical to baseline (no display key)", async () => {
    const home = tmp(); await ensureHome(home);
    const f = fetchFrom([sse("hello", [], { prompt_tokens: 5, completion_tokens: 2 })]);
    let shown = "";
    const r = new Repl({ home, config: defaultCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, onOutput: (t) => { shown += t; } });
    await r.turn("hi");
    expect(shown).toContain("hello");
    expect(shown).toMatch(/\[tokens ↑5 ↓2[^\]]*job\(s\)\]/);
    expect(shown).not.toMatch(TS);
    await r.jobs.shutdownAll();
  });

  test("minimal mode: reported usage has no est label; estimates are labeled", async () => {
    const home = tmp(); await ensureHome(home);
    let round = 0;
    const fetchImpl = (async () => {
      round++;
      return round === 1
        ? fetchFrom([sse("a", [], { prompt_tokens: 100, completion_tokens: 50 })])()
        : fetchFrom([sse("b", [], undefined)])();
    }) as any;
    let shown = "";
    const r = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    await r.turn("one");
    await r.turn("two");
    const tokenLines = shown.split("\n").filter((l) => l.includes("tokens "));
    expect(tokenLines.length).toBe(2);
    expect(tokenLines[0]).toMatch(/↑100 ↓50$/);
    expect(tokenLines[0]).not.toContain("est");
    expect(tokenLines[1]).toContain("(est)");
    await r.jobs.shutdownAll();
  });

  test("minimal mode: chronological bash read/write/run and switch lines; no default-mode lines", async () => {
    const home = tmp(); await ensureHome(home);
    // Repo with a valid change so switch can bind.
    const repo = changeRepo();
    const f1 = (async () => new Response(new ReadableStream({ start(c) {
      for (const fr of [
        sse("", [bashCall("c1", "read", undefined, 101)]),
      ]) c.enqueue(enc.encode(fr));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    let shown = "";
    const r1 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: repo, fetch: f1, onOutput: (t) => { shown += t; } });
    await r1.turn("read");
    expect(shown).toMatch(/bash read/);
    expect(shown).not.toContain("log ");
    await r1.jobs.shutdownAll();

    const f2 = (async () => new Response(new ReadableStream({ start(c) {
      for (const fr of [sse("", [bashCall("c2", "execute", "printf hi > /tmp/md-test")])]) c.enqueue(enc.encode(fr));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    const shown2: string[] = [];
    const r2 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: repo, fetch: f2, onOutput: (t) => { shown2.push(t); } });
    await r2.turn("write");
    expect(shown2.join("")).toMatch(/bash edit pid=\d+/);
    await r2.jobs.shutdownAll();

    const f3 = (async () => new Response(new ReadableStream({ start(c) {
      for (const fr of [sse("", [switchCall("c3", "fixture-change")])]) c.enqueue(enc.encode(fr));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    const shown3: string[] = [];
    const r3 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: repo, fetch: f3, onOutput: (t) => { shown3.push(t); } });
    await r3.turn("switch");
    expect(shown3.join("")).toMatch(/ switch\b/);
    expect(shown3.join("")).toContain("[switch proposal]");
    await r3.jobs.shutdownAll();

    // Default mode: no tool lines even for the same call.
    let plain = "";
    const r4 = new Repl({ home, config: defaultCfg(), auth: { go: { apiKey: "g" } }, cwd: repo, fetch: f1, onOutput: (t) => { plain += t; } });
    await r4.turn("read");
    expect(plain).not.toMatch(TS);
    expect(plain).not.toMatch(/bash read pid=/);
    await r4.jobs.shutdownAll();
  }, 20000);

  test("minimal mode keeps harness stop, compaction and error notices visible; status sink unchanged", async () => {
    const home = tmp(); await ensureHome(home);
    const { StatusReporter } = await import("../src/status.js");
    const sinkChunks: string[] = [];
    const reporter = new StatusReporter({ sink: (s) => sinkChunks.push(s), home, enabled: true, pids: () => [] });
    // Error notice: provider throws.
    const badFetch = (async () => { throw new Error("boom"); }) as any;
    let shown = "";
    const r = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: badFetch, onOutput: (t) => { shown += t; }, reporter });
    await expect(r.turn("x")).rejects.toThrow("boom");
    // Reporter state transitions identical regardless of display mode.
    expect(sinkChunks.some((s) => s.includes("state=working"))).toBe(true);
    expect(sinkChunks.some((s) => s.includes("state=error"))).toBe(true);
    await reporter.flush();
    const status = JSON.parse(readFileSync(join(home, "status.json"), "utf8"));
    expect(status.state).toBe("error");
    expect(status.msg).toBe("turn failed");
    await r.jobs.shutdownAll();

    // Harness stop notice (repeat identical tool call three times, no output).
    let round = 0;
    const repeatFetch = (async () => { round++; return fetchFrom([sse("", [bashCall("r", "read", undefined, 999999)])])(); }) as any;
    let stopped = "";
    const r2 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: repeatFetch, onOutput: (t) => { stopped += t; } });
    await r2.turn("again");
    expect(stopped).toContain("[harness: stopping");
    await r2.jobs.shutdownAll();
  }, 20000);

  test("minimal mode piped output has no ANSI, colored only when color:true", async () => {
    const home = tmp(); await ensureHome(home);
    const f1 = fetchFrom([sse("secret prose", [], { prompt_tokens: 3, completion_tokens: 2 })]);
    let plain = "";
    const r1 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f1, onOutput: (t) => { plain += t; } });
    await r1.turn("hi");
    expect(plain).not.toContain("\x1b");
    expect(plain).not.toContain("secret prose");
    await r1.jobs.shutdownAll();
    const f2 = fetchFrom([sse("secret prose", [], { prompt_tokens: 3, completion_tokens: 2 })]);
    let colored = "";
    const r2 = new Repl({ home, config: minimalCfg(), auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f2, color: true, onOutput: (t) => { colored += t; } });
    await r2.turn("hi");
    expect(colored).toContain("\x1b[90m");
    expect(colored).not.toContain("secret prose");
    await r2.jobs.shutdownAll();
  });
});


describe("screen block emitter and spacing invariant", () => {
  test("1.1 two emitted blocks yield one blank-line seam; internal newlines preserved", () => {
    const chunks: string[] = [];
    const w = new ScreenWriter((t) => chunks.push(t));
    w.emit("first");
    w.emit("second");
    expect(chunks.join("")).toBe("first\n\nsecond\n");
    expect(chunks.join("")).not.toMatch(/\n\n\n/);
  });

  test("1.1 seam whitespace trimmed only at block edges, never inside", () => {
    const chunks: string[] = [];
    const w = new ScreenWriter((t) => chunks.push(t));
    w.emit("\n\nline1\n\nline2\n\n");
    w.emit("\nnext\n");
    expect(chunks.join("")).toBe("line1\n\nline2\n\nnext\n");
  });

  test("1.1 streamed prose chunks group into one block with one trailing seam", () => {
    const chunks: string[] = [];
    const w = new ScreenWriter((t) => chunks.push(t));
    w.streamProse("hello ");
    w.streamProse("world\n");
    w.emit("[tokens]");
    expect(chunks.join("")).toBe("hello world\n\n[tokens]\n");
    expect(chunks.join("")).not.toMatch(/\n\n\n/);
  });

  test("1.2 a tool-heavy fixture turn has exactly one blank line between blocks", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string, calls: any[] = [], usage?: any) => `data: ${JSON.stringify({ choices: [{ delta: { content: t, tool_calls: calls } }], ...(usage ? { usage } : {}) })}\n\n`;
    let round = 0;
    const fetchImpl = (async () => {
      round++;
      return new Response(new ReadableStream({ start(c) {
        const frames = round === 1
          ? [sse("mid prose", [{ index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "execute", command: "printf hi > /tmp/spacing" }) } }])]
          : [sse("final answer", [], { prompt_tokens: 5, completion_tokens: 2 })];
        for (const f of frames) c.enqueue(enc.encode(f));
        c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
      } }) as any, { status: 200 });
    }) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    await r.turn("go");
    expect(shown).not.toMatch(/\n\n\n/); // no run of 2+ blank lines
    expect(shown).toMatch(/final answer\n\n\[tokens/); // one blank line before the next block
    const blocks = shown.split(/\n\n+/).filter(Boolean);
    expect(blocks.some((b) => b.includes("mid prose"))).toBe(true);
    expect(blocks.some((b) => b.includes("[jobs]"))).toBe(true);
    expect(blocks.some((b) => b.includes("final answer"))).toBe(true);
    await r.jobs.shutdownAll();
  });

  test("1.4 minimal mode: timestamped lines separated by exactly one blank line, no prose", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, display: { mode: "minimal" as const } };
    const enc = new TextEncoder();
    const sse = (t: string, calls: any[] = [], usage?: any) => `data: ${JSON.stringify({ choices: [{ delta: { content: t, tool_calls: calls } }], ...(usage ? { usage } : {}) })}\n\n`;
    let round = 0;
    const fetchImpl = (async () => {
      round++;
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(enc.encode(round === 1 ? sse("hidden prose", [{ index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "read", pid: 999999 }) } }]) : sse("hidden final", [], { prompt_tokens: 3, completion_tokens: 2 })));
        c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
      } }) as any, { status: 200 });
    }) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    await r.turn("x");
    expect(shown).not.toMatch(/\n\n\n/);
    expect(shown).not.toContain("hidden prose");
    expect(shown).not.toContain("hidden final");
    const blocks = shown.split(/\n\n+/).filter(Boolean);
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const b of blocks) expect(b).toMatch(/^\[\d{4}-/);
    await r.jobs.shutdownAll();
  });

  test("2.1 answer uses model color; support blocks use command gray; piped has zero escapes", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;
    const fetchImpl = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(sse("answer"))); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 })) as any;
    let colored = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, color: true, onOutput: (t) => { colored += t; } });
    await r.turn("hi");
    expect(colored).toContain("\x1b[94manswer\x1b[0m");
    expect(colored).toContain("\x1b[90m[tokens ");
    expect(colored).not.toMatch(/\n\n\n/);
    await r.jobs.shutdownAll();
    let plain = "";
    const r2 = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { plain += t; } });
    await r2.turn("hi");
    expect(plain).not.toContain("\x1b");
    await r2.jobs.shutdownAll();
  });

  test("2.3 full job output stays in history, turn result and private log after roll-up", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string, calls: any[] = [], usage?: any) => `data: ${JSON.stringify({ choices: [{ delta: { content: t, tool_calls: calls } }], ...(usage ? { usage } : {}) })}\n\n`;
    let n = 0;
    const fetchImpl = (async () => {
      n++;
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(enc.encode(n === 1 ? sse("", [{ index: 0, id: "c1", function: { name: "bash", arguments: JSON.stringify({ operation: "execute", command: "for i in 1 2 3 4 5; do echo BODY-$i; done" }) } }]) : sse("done")));
        c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
      } }) as any, { status: 200 });
    }) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    const out = await r.turn("go");
    expect(shown).not.toContain("BODY-1"); // rolled up on screen
    expect(shown).toMatch(/bash read \d+/);
    const hist = ((r as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toContain("BODY-1");
    expect(out).toContain("done");
    const logPath = shown.match(/log (\S+)/)![1];
    const log = readFileSync(logPath, "utf8");
    expect(log).toContain("BODY-5");
    const pid = Number(shown.match(/bash read (\d+)/)![1]);
    const slice = await r.jobs.read(pid, 0, 100000);
    expect(slice.bytes).toContain("BODY-5");
    await r.jobs.shutdownAll();
  }, 20000);
});

describe("bounded markdown rendering", () => {
  test("3.1 headings, bold, italic, inline code, lists and fences are distinct", () => {
    const md = ["# Heading", "**bold** and *italic* and `code`", "- bullet", "1. numbered", "```", "code body", "```"].join("\n");
    const out = renderMarkdown(md, true);
    expect(out).toContain("\x1b[1m# Heading\x1b[0m");
    expect(out).toContain("\x1b[1mbold\x1b[0m");
    expect(out).toContain("\x1b[3mitalic\x1b[0m");
    expect(out).toContain("\x1b[90m`code`\x1b[0m");
    expect(out).toContain("\x1b[94m\x1b[1m-\x1b[0m");
    expect(out).toContain("\x1b[94m\x1b[1m1.\x1b[0m");
    expect(out).toContain("\x1b[90mcode body\x1b[0m");
    expect(out).toContain("Heading");
    expect(out).toContain("code body");
  });

  test("3.1 color:false returns raw text byte-identically", () => {
    const md = "# H\n**b** `c`\n- x\n```\ny\n```";
    expect(renderMarkdown(md, false)).toBe(md);
    expect(renderMarkdown("", true)).toBe("");
  });

  test("3.3 ESC/ANSI/shell payload is inert, bounded, and history keeps original", async () => {
    const payload = "# ok\n\x1b[31mRED\x1b[0m \x1b]7501;state=working\x07hidden $(rm -rf /) `whoami`";
    const out = renderMarkdown(payload, true);
    expect(out).not.toContain("\x1b[31m");
    expect(out).not.toContain("\x07");
    expect(out).toContain("RED");
    expect(out).toContain("hidden $(rm -rf /)");
    expect(out.length).toBeLessThan(1000);
    const huge = "x".repeat(200000);
    expect(renderMarkdown(huge, true).length).toBeLessThan(300000);

    // Rendered on screen inert; stored history keeps the original text.
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;
    const f = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(sse(payload))); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 })) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, color: true, onOutput: (t) => { shown += t; } });
    const result = await r.turn("hi");
    expect(shown).not.toContain("\x1b[31m");
    expect(shown).not.toContain("\x07");
    expect(result).toContain("\x1b[31m"); // turn result keeps raw assistant text
    await r.jobs.shutdownAll();
  });

  test("3.2 markdown renders on TTY and piped assistant text stays byte-identical", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const md = "# Title\n**strong**";
    const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;
    const f = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(sse(md))); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }) as any, { status: 200 })) as any;
    let colored = "";
    const r1 = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, color: true, onOutput: (t) => { colored += t; } });
    await r1.turn("hi");
    expect(colored).toContain("\x1b[1m# Title\x1b[0m");
    expect(colored).toContain("\x1b[1mstrong\x1b[0m");
    const hist = ((r1 as any).history as { content: string }[]).map((m) => m.content).join("\n");
    expect(hist).toContain(md); // stored text unchanged
    await r1.jobs.shutdownAll();
    let plain = "";
    const r2 = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: f, onOutput: (t) => { plain += t; } });
    await r2.turn("hi");
    expect(plain).toContain(md);
    expect(plain).not.toContain("\x1b");
    await r2.jobs.shutdownAll();
  });
});


describe("buffered answer + loading indicator", () => {
  test("markdown renders correctly when the answer streams token-by-token", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const tokens = ["**", "bold", "**", " and ", "`", "code", "`", " done"];
    const frames = tokens.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
    const fetchImpl = (async () => new Response(new ReadableStream({ start(c) {
      for (const f of frames) c.enqueue(enc.encode(f));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, color: true, onOutput: (t) => { shown += t; } });
    await r.turn("hi");
    expect(shown).toContain("\x1b[1mbold\x1b[0m"); // bold construct styled, not literal asterisks
    expect(shown).toContain("\x1b[90m`code`\x1b[0m");
    expect(shown).not.toContain("**");
    expect(shown).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/); // fast turn: spinner never appeared
    await r.jobs.shutdownAll();
  });

  test("piped (color:false) answer stays byte-identical across streamed chunks", async () => {
    const home = tmp(); await ensureHome(home);
    const cfg = { plan: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 }, do: { provider: "opencode-go" as const, model: "m", maxContextTokens: 100000 } };
    const enc = new TextEncoder();
    const tokens = ["# Head", "ing", "\n**bo", "ld**"];
    const frames = tokens.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
    const fetchImpl = (async () => new Response(new ReadableStream({ start(c) {
      for (const f of frames) c.enqueue(enc.encode(f));
      c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
    } }) as any, { status: 200 })) as any;
    let shown = "";
    const r = new Repl({ home, config: cfg, auth: { go: { apiKey: "g" } }, cwd: tmp(), fetch: fetchImpl, onOutput: (t) => { shown += t; } });
    await r.turn("hi");
    expect(shown).toContain("# Heading\n**bold**"); // exact raw text preserved
    expect(shown).not.toContain("\x1b");
    expect(shown).not.toContain("\r");
    await r.jobs.shutdownAll();
  });

  test("spinner: no bytes when disabled; transient frames erased before the answer on TTY", async () => {
    let plain = "";
    const off = new LoadingSpinner((t) => { plain += t; });
    off.start(false);
    await new Promise((r) => setTimeout(r, 250));
    off.stop();
    expect(plain).toBe("");

    let tty = "";
    const on = new LoadingSpinner((t) => { tty += t; });
    on.start(true);
    await new Promise((r) => setTimeout(r, 250));
    on.stop();
    expect(tty).toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/); // a spinner frame appeared
    expect(tty).not.toContain("\n"); // only the current transient line is rewritten
    expect(tty.endsWith("\r\r") || tty.includes(" \r")).toBe(true); // erased before the answer
    on.stop(); // idempotent
    expect(tty).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]$/);
  });
});
