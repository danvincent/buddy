// Live OpenCode Zen/Go smoke (task 7.2). Key ONLY from $OPENCODE_API_KEY; never printed.
// Probes /models then one minimal chat completion accepting the bash tool schema.
// Prints statuses, model ids, latency — no secrets, no prompt content beyond fixed probes.
export {};
const key = process.env.OPENCODE_API_KEY;
if (!key) { console.error("OPENCODE_API_KEY not set"); process.exit(2); }
const redact = (s: string) => s.split(key).join("[REDACTED]");
const bases: Record<string, string[]> = {
  zen: [process.env.BUDDY_ZEN_BASE ?? "https://opencode.ai/inference/openai/v1"],
  go: [process.env.BUDDY_GO_BASE ?? "https://opencode.ai/inference/go/openai/v1"],
};
const summary: Record<string, unknown> = {};
for (const [svc, urls] of Object.entries(bases)) {
  let working: string | null = null;
  let models: string[] = [];
  for (const b of urls) {
    const t0 = performance.now();
    try {
      const r = await fetch(`${b}/models`, { headers: { authorization: `Bearer ${key}` } });
      const ms = Math.round(performance.now() - t0);
      if (r.ok) {
        const j = await r.json() as any;
        models = (j.data ?? []).map((m: any) => m.id).slice(0, 20);
        working = b;
        summary[svc] = { base: b, modelsStatus: r.status, latencyMs: ms, modelCount: (j.data ?? []).length, sampleModels: models.slice(0, 5) };
        break;
      }
      summary[svc] = { ...(summary[svc] as object ?? {}), [`${b}`]: `http ${r.status}` };
    } catch (e) { summary[svc] = { ...(summary[svc] as object ?? {}), [`${b}`]: `network: ${(e as Error).message}` }; }
  }
  if (!working || !models.length) { summary[svc] = { ...(summary[svc] as object ?? {}), chat: "skipped: no working base or empty model list" }; continue; }
  // Minimal completion: fixed probe, tiny budget, bash tool offered to verify schema acceptance.
  // Try up to 3 cheap models; failures cost nothing, first success stops.
  const candidates = [...models.filter((m) => /mini|haiku|flash|3\.5|4o-mini/i.test(m)), ...models].slice(0, 3);
  for (const model of candidates) {
    const t0 = performance.now();
    try {
    const r = await fetch(`${working}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`, "content-type": "application/json", accept: "text/event-stream",
        ...(svc === "go" ? { "x-opencode-session": crypto.randomUUID() } : {}),
      },
      body: JSON.stringify({
        model, max_tokens: 8,
        messages: [{ role: "user", content: "Reply with exactly: ok" }],
        tools: [{ type: "function", function: { name: "bash", description: "t", parameters: { type: "object", properties: { operation: { type: "string" } } } } }],
        stream: true,
      }),
    });
    const ms = Math.round(performance.now() - t0);
    const text = redact(await r.text());
    summary[svc] = {
      ...(summary[svc] as object), chatModel: model, chatStatus: r.status, latencyMs: ms,
      sseFrames: (text.match(/data:/g) ?? []).length, doneMarker: text.includes("[DONE]"),
      textSample: text.slice(0, 160),
    };
    if (r.ok) break;
  } catch (e) { summary[svc] = { ...(summary[svc] as object), chat: `network: ${redact((e as Error).message)}` }; break; }
  }
}
console.log(JSON.stringify(summary, null, 2));
