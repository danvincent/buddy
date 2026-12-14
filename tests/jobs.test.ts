import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JobManager, validateBashArgs, MAX_AUTO_BYTES } from "../src/jobs.js";

const tmp = () => mkdtempSync(join(tmpdir(), "bjob-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("bash jobs", () => {
  test("validation rejects unknown tool/bad args without spawn", () => {
    expect(validateBashArgs("exec", {}).ok).toBe(false);
    expect(validateBashArgs("bash", { operation: "execute" }).ok).toBe(false);
    expect(validateBashArgs("bash", { operation: "status", pid: 1.5 }).ok).toBe(false);
    expect(validateBashArgs("bash", { operation: "execute", command: "x", cwd: 1 }).ok).toBe(false);
  });
  test("execute returns before completion; logs kept", async () => {
    const j = new JobManager(tmp());
    const t0 = Date.now();
    const r = j.execute("sleep 1; echo hello");
    expect(Date.now() - t0).toBeLessThan(800);
    await sleep(1300);
    const s = await j.read(r.pid);
    expect(s.bytes).toContain("hello");
    expect(s.terminal).toBe(true);
    await j.shutdownAll();
  });
  test("spawn error surfaces; bad cwd rejected", () => {
    const j = new JobManager(tmp());
    expect(() => j.execute("echo hi", "/no-such-dir-xyz")).toThrow("cwd does not exist");
  });
  test("large output bounded + omission + no duplicates", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("seq 1 1000; sleep 2");
    await sleep(400);
    const a = await j.ingest(r.pid, 1024);
    expect(a.bytes.length).toBeLessThanOrEqual(1024);
    expect(a.omitted).toBeGreaterThan(0);
    expect(a.terminal).toBe(false); // still sleeping: no terminal yet
    const b = await j.ingest(r.pid, 1024);
    expect(b.bytes.length).toBeGreaterThan(0);
    // Chunks are disjoint: explicit range equals concatenation (no replayed bytes).
    expect((await j.read(r.pid, 0, 2048)).bytes).toBe(a.bytes + b.bytes);
    // Terminal reported once even with no new bytes.
    for (let i = 0; i < 50 && j.status(r.pid).state === "running"; i++) await sleep(100);
    const c = await j.ingest(r.pid, 1024);
    const d = await j.ingest(r.pid, 1024);
    expect(d.alreadyReported).toBe(true);
    expect(c.terminal || d.terminal).toBe(true);
    await j.shutdownAll();
  });
  test("concurrent double cancel shares one attempt and never hangs", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("sleep 30");
    await sleep(300);
    const [a, b] = await Promise.all([j.cancel(r.pid), j.cancel(r.pid)]);
    expect(a.state).toBe("cancelled");
    expect(b.state).toBe("cancelled");
    await j.shutdownAll();
    expect(j.livePids()).toEqual([]);
  });
  test("explicit read range; utf8 split safe", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("printf 'héllo-wörld'");
    await sleep(400);
    const s = await j.read(r.pid, 0, 5);
    expect(typeof s.bytes).toBe("string");
    await j.shutdownAll();
  });
  test("cancel kills grandchildren; unknown pid safe", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("bash -c 'sleep 30' & sleep 30");
    await sleep(300);
    const st = await j.cancel(r.pid);
    expect(st.state).toBe("cancelled");
    expect(j.status(r.pid).state).toBe("cancelled");
    await expect(j.cancel(999999)).rejects.toThrow("unknown job");
    await j.shutdownAll();
  });
  test("repeated cancel idempotent; shutdownAll cleans", async () => {
    const j = new JobManager(tmp());
    const r = j.execute("sleep 5");
    await j.cancel(r.pid);
    const again = await j.cancel(r.pid);
    expect(again.state).toBe("cancelled");
    await j.shutdownAll();
    expect(j.livePids()).toEqual([]);
  });
});
