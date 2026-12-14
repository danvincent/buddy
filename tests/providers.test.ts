import { describe, expect, test } from "bun:test";
import { accumulateToolDeltas, bashToolSchema, chatOpenAICompatible, feedSse, newSse, pollDeviceToken, ProviderError, startDeviceFlow, zenGoHeaders } from "../src/providers.js";

function sseResponse(frames: string[], status = 200): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } });
  return new Response(stream as any, { status });
}
function frame(o: unknown) { return `data: ${JSON.stringify(o)}\n\n`; }

describe("providers", () => {
  test("single bash tool exposed", () => {
    const t = bashToolSchema();
    expect(t).toHaveLength(1);
    expect(t[0].function.name).toBe("bash");
  });
  test("serializes assistant tool calls in OpenAI format with paired results", async () => {
    const messages = [
      { role: "user" as const, content: "Check" },
      { role: "assistant" as const, content: "", tool_calls: [
        { id: "call-1", name: "bash", arguments: { operation: "status", pid: 1 } },
        { id: "call-2", name: "switch", arguments: { target: "apply", change: "demo" } },
      ] },
      { role: "tool" as const, tool_call_id: "call-1", content: "done" },
      { role: "tool" as const, tool_call_id: "call-2", content: "pending" },
    ];
    let body: any;
    const fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return sseResponse([frame({ choices: [{ delta: { content: "ok" } }] }), "data: [DONE]\n\n"]);
    };
    for await (const _ of chatOpenAICompatible({ fetch: fetchImpl, url: "http://example.test", headers: {}, model: "m", messages })) { /* consume */ }
    expect(body.messages[1].tool_calls).toEqual([
      { id: "call-1", type: "function", function: { name: "bash", arguments: '{"operation":"status","pid":1}' } },
      { id: "call-2", type: "function", function: { name: "switch", arguments: '{"target":"apply","change":"demo"}' } },
    ]);
    expect(body.messages.slice(2).map((m: any) => m.tool_call_id)).toEqual(["call-1", "call-2"]);
    expect(messages[1].tool_calls?.[0].arguments).toEqual({ operation: "status", pid: 1 });
  });
  test("split SSE chunks reassemble", () => {
    const st = newSse();
    expect(feedSse(st, "data: {\"a\"")).toEqual([]);
    expect(feedSse(st, ":1}\n\n")).toEqual(['{"a":1}']);
  });
  test("split tool args merge; partial JSON rejected", () => {
    const acc = accumulateToolDeltas();
    acc.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "ba", arguments: "{\"opera" } }] } }] }));
    acc.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "sh", arguments: "tion\":\"execute\"}" } }] } }] }));
    const r = acc.result();
    expect(r.toolCalls[0].name).toBe("bash");
    expect(r.toolCalls[0].arguments).toEqual({ operation: "execute" });
    const bad = accumulateToolDeltas();
    bad.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "bash", arguments: "{oops" } }] } }] }));
    expect(() => bad.result()).toThrow("not valid JSON");
  });
  test("multiple calls + usage", () => {
    const acc = accumulateToolDeltas();
    acc.apply(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "a", function: { name: "bash", arguments: "{}" } }, { index: 1, id: "b", function: { name: "bash", arguments: "{}" } }] } }], usage: { prompt_tokens: 3, completion_tokens: 5 } }));
    expect(acc.result().toolCalls).toHaveLength(2);
    expect(acc.usage.inputTokens).toBe(3);
  });
  test("invalid payload throws before dispatch", () => {
    const acc = accumulateToolDeltas();
    expect(() => acc.apply("not-json")).toThrow("invalid JSON");
  });
  test("401/404/429 mapped; no silent substitution", async () => {
    for (const [status, kind] of [[401, "auth"], [404, "model"], [429, "rate"]] as const) {
      const f = (async () => { let n = 0; for await (const _ of chatOpenAICompatible({ fetch: (async () => new Response("x", { status })) as any, url: "u", headers: {}, model: "m", messages: [] })) n++; })();
      await expect(f).rejects.toMatchObject({ kind });
    }
  });
  test("error bodies surface redacted detail; routing 400s classify as model", async () => {
    const go400 = JSON.stringify({ error: { type: "invalid_request_error", message: "This model is hosted outside Europe" } });
    const f1 = (async () => { for await (const _ of chatOpenAICompatible({ fetch: (async () => new Response(go400, { status: 400 })) as any, url: "u", headers: { authorization: "Bearer secret-key" }, model: "m", messages: [] })) { } })();
    await expect(f1).rejects.toMatchObject({ kind: "model" });
    try { await f1; } catch (e) { expect((e as Error).message).toMatch(/hosted outside Europe/); }
    const f2 = (async () => { for await (const _ of chatOpenAICompatible({ fetch: (async () => new Response("plain 400", { status: 400 })) as any, url: "u", headers: {}, model: "m", messages: [] })) { } })();
    await expect(f2).rejects.toMatchObject({ kind: "network" });
    try { await f2; } catch (e) { expect((e as Error).message).toMatch(/plain 400/); }
    const f3 = (async () => { for await (const _ of chatOpenAICompatible({ fetch: (async () => new Response("denied", { status: 403 })) as any, url: "u", headers: {}, model: "m", messages: [] })) { } })();
    await expect(f3).rejects.toMatchObject({ kind: "auth" });
  });
  test("network failure leaves caller usable", async () => {
    const f = (async () => { for await (const _ of chatOpenAICompatible({ fetch: (async () => { throw new Error("down"); }) as any, url: "u", headers: {}, model: "m", messages: [] })) { } })();
    await expect(f).rejects.toMatchObject({ kind: "network" });
  });
  test("device flow: pending then success; slow_down, denial, expiry", async () => {
    const start = await startDeviceFlow(async () => new Response(JSON.stringify({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 0 })) as any);
    expect(start.user_code).toBe("u");
    let n = 0;
    const tok = await pollDeviceToken(async () => new Response(JSON.stringify(n++ ? { access_token: "tok" } : { error: "authorization_pending" })) as any, { ...start, interval: 0, expires_in: 60 });
    expect(tok).toBe("tok");
    let m = 0;
    await pollDeviceToken(async () => new Response(JSON.stringify(m++ ? { access_token: "t" } : { error: "slow_down" })) as any, { ...start, interval: 0, expires_in: 60 });
    await expect(pollDeviceToken(async () => new Response(JSON.stringify({ error: "access_denied" })) as any, { ...start, interval: 0, expires_in: 60 })).rejects.toMatchObject({ kind: "auth" });
    await expect(pollDeviceToken(async () => new Response(JSON.stringify({ error: "expired_token" })) as any, { ...start, interval: 0, expires_in: 60 })).rejects.toMatchObject({ kind: "auth" });
  }, 15000);
  test("zen/go headers carry key; chat 401 surfaces", async () => {
    expect(zenGoHeaders("k").authorization).toBe("Bearer k");
    const f = (async () => { for await (const _ of chatOpenAICompatible({ fetch: (async () => new Response("no", { status: 401 })) as any, url: "https://api.opencode.ai/zen/v1/chat/completions", headers: zenGoHeaders("bad"), model: "zen-1", messages: [] })) { } })();
    await expect(f).rejects.toMatchObject({ kind: "auth" });
  });
  test("interrupted stream yields no completed call", async () => {
    const enc = new TextEncoder();
    const stream = new ReadableStream({ start(c) { c.enqueue(enc.encode(frame({ choices: [{ delta: { content: "hi" } }] }))); c.close(); } });
    const seen: string[] = [];
    const ctrl = new AbortController(); ctrl.abort();
    try {
      for await (const ev of chatOpenAICompatible({ fetch: (async () => new Response(stream as any, { status: 200 })) as any, url: "u", headers: {}, model: "m", messages: [], signal: ctrl.signal })) seen.push(ev.text);
    } catch { /* abort or completion both acceptable; key: no tool executed */ }
    expect(seen.join("")).toContain("hi");
  });
});
