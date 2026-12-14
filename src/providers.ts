// Direct hosted inference: Copilot device flow + OpenCode Zen/Go (OpenAI-compatible SSE).
// Endpoints are overridable; see docs/protocols.md for verification status.
export interface ChatMsg { role: "system" | "user" | "assistant" | "tool"; content: string; tool_call_id?: string; name?: string; tool_calls?: { id: string; name: string; arguments: unknown }[]; }
export interface ToolCall { id: string; name: string; arguments: unknown; }
export interface AssistantMsg { text: string; toolCalls: ToolCall[]; }
export interface Usage { inputTokens?: number; outputTokens?: number; }
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Minimal model-visible switch proposal schema. Only `bash` and `switch` are exposed. */
export function switchToolSchema() {
  return [{
    type: "function" as const,
    function: {
      name: "switch",
      description: "Propose a handoff to Apply for one named OpenSpec change. This does NOT switch agents: Buddy shows the target and waits for explicit user approval. Only Propose and Update may call it.",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["apply"] },
          change: { type: "string", minLength: 1 },
        },
        required: ["target", "change"], additionalProperties: false,
      },
    },
  }];
}

/** Full tool list advertised to providers: exactly bash + switch. */
export function modelToolSchemas() {
  return [...bashToolSchema(), ...switchToolSchema()];
}

/** Validate a model-proposed switch. Never infers authorization from arguments. */
export function validateSwitchArgs(args: unknown): { ok: true; change: string } | { ok: false; error: string } {
  if (typeof args !== "object" || args === null) return { ok: false, error: "switch arguments must be an object" };
  const a = args as Record<string, unknown>;
  if (a.target !== "apply") return { ok: false, error: "switch target must be apply" };
  if (typeof a.change !== "string" || !a.change.trim()) return { ok: false, error: "switch change must be a nonempty name" };
  if (Object.keys(a).some((k) => k !== "target" && k !== "change")) return { ok: false, error: "switch has unknown fields" };
  return { ok: true, change: a.change.trim() };
}

export function bashToolSchema() {
  return [{
    type: "function" as const,
    function: {
      name: "bash",
      description: "Execute/inspect/cancel one async shell job. Operations: execute {command,cwd?}, status {pid}, read {pid,offset?,limit?}, cancel {pid}.",
      parameters: {
        type: "object",
        properties: {
          operation: { type: "string", enum: ["execute", "status", "read", "cancel"] },
          command: { type: "string" }, cwd: { type: "string" },
          pid: { type: "number" }, offset: { type: "number" }, limit: { type: "number" },
        },
        required: ["operation"], additionalProperties: false,
      },
    },
  }];
}

export class ProviderError extends Error {
  kind: "auth" | "entitlement" | "model" | "rate" | "network" | "payload";
  status?: number;
  constructor(kind: ProviderError["kind"], msg: string, status?: number) { super(msg); this.kind = kind; this.status = status; }
}

// --- SSE parsing (split-chunk safe) ---
export interface SseState { buf: string; }
export function newSse(): SseState { return { buf: "" }; }
// Feed arbitrary text chunk; returns complete `data:` payloads (excluding [DONE]).
export function feedSse(st: SseState, chunk: string): string[] {
  st.buf += chunk;
  const out: string[] = [];
  let idx: number;
  while ((idx = st.buf.indexOf("\n\n")) >= 0) {
    const block = st.buf.slice(0, idx);
    st.buf = st.buf.slice(idx + 2);
    for (const line of block.split("\n")) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const data = t.slice(5).trim();
      if (data === "[DONE]") continue;
      out.push(data);
    }
  }
  return out;
}

// --- OpenAI-compatible delta accumulation (Copilot + Zen/Go share shape) ---
interface Pending { id: string; name: string; args: string; }
export function accumulateToolDeltas(): {
  text: string; usage: Usage; pending: Map<number, Pending>;
  apply(data: string): void; result(): AssistantMsg;
} {
  let text = "";
  const usage: Usage = {};
  const pending = new Map<number, Pending>();
  function apply(data: string) {
    let j: any;
    try { j = JSON.parse(data); } catch { throw new ProviderError("payload", "invalid JSON payload from provider"); }
    const ch = j.choices?.[0]?.delta ?? j.choices?.[0]?.message ?? {};
    if (typeof ch.content === "string") text += ch.content;
    for (const tc of ch.tool_calls ?? []) {
      const i = tc.index ?? 0;
      const p = pending.get(i) ?? { id: "", name: "", args: "" };
      if (tc.id) p.id = tc.id;
      if (tc.function?.name) p.name += tc.function.name;
      if (typeof tc.function?.arguments === "string") p.args += tc.function.arguments;
      pending.set(i, p);
    }
    if (j.usage) { usage.inputTokens = j.usage.prompt_tokens; usage.outputTokens = j.usage.completion_tokens; }
  }
  function result(): AssistantMsg {
    const toolCalls: ToolCall[] = [];
    for (const p of pending.values()) {
      if (!p.name) throw new ProviderError("payload", "incomplete tool call (missing name)");
      let args: unknown;
      try { args = p.args ? JSON.parse(p.args) : {}; }
      catch { throw new ProviderError("payload", "tool arguments are not valid JSON; not executed"); }
      toolCalls.push({ id: p.id || `call_${toolCalls.length}`, name: p.name, arguments: args });
    }
    return { text, toolCalls };
  }
  return { get text() { return text; }, usage, pending, apply, result };
}

export async function* chatOpenAICompatible(opts: {
  fetch: Fetch; url: string; headers: Record<string, string>;
  model: string; messages: ChatMsg[]; signal?: AbortSignal;
}): AsyncGenerator<{ text: string; done: AssistantMsg & { usage: Usage } | null }> {
  const res = await opts.fetch(opts.url, {
    method: "POST", signal: opts.signal,
    headers: { "content-type": "application/json", accept: "text/event-stream", ...opts.headers },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages.map((message) => message.tool_calls
        ? { ...message, tool_calls: message.tool_calls.map((call) => ({
            id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) },
          })) }
        : message),
      tools: modelToolSchemas(), tool_choice: "auto", stream: true,
    }),
  }).catch((e) => { throw new ProviderError("network", `request failed: ${(e as Error).message}`); });
  if (!res.ok) {
    // Capture server detail (redacted) so failures like routing/model 400s are actionable.
    let detail = "";
    try {
      const raw = (await res.text()).slice(0, 500);
      const auth = opts.headers["authorization"] ?? opts.headers["Authorization"] ?? "";
      detail = auth ? raw.split(auth).join("[REDACTED]") : raw;
      const parsed = JSON.parse(raw) as any;
      const msg = parsed?.error?.message ?? parsed?.message;
      if (typeof msg === "string" && msg) detail = msg.slice(0, 300);
    } catch { /* keep raw detail or empty */ }
    const suffix = detail ? `: ${detail}` : "";
    if (res.status === 401) throw new ProviderError("auth", `authentication failed (401); re-run /login${suffix}`, res.status);
    if (res.status === 403) throw new ProviderError("auth", `authentication failed (403); re-run /login${suffix}`, res.status);
    if (res.status === 404 || res.status === 422) throw new ProviderError("model", `model unavailable (${res.status}); check configured model${suffix}`, res.status);
    if (res.status === 429) throw new ProviderError("rate", `rate limited; wait and retry${suffix}`, 429);
    if (res.status === 402) throw new ProviderError("entitlement", `no entitlement (402)${suffix}`, res.status);
    if (res.status === 400 && /model|rout|region|session|tool/i.test(detail)) throw new ProviderError("model", `request rejected (400); check model/routing${suffix}`, res.status);
    throw new ProviderError("network", `provider error ${res.status}${suffix}`, res.status);
  }
  if (!res.body) throw new ProviderError("payload", "empty response body");
  const acc = accumulateToolDeltas();
  const sse = newSse();
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const data of feedSse(sse, dec.decode(value, { stream: true }))) {
      try { acc.apply(data); } catch (e) { throw e; }
      yield { text: acc.text, done: null };
    }
  }
  for (const data of feedSse(sse, "")) acc.apply(data);
  yield { text: acc.text, done: { ...acc.result(), usage: acc.usage } };
}

// --- Copilot device flow (Buddy-managed; no agent CLI) ---
export const COPILOT_DEVICE_CODE_URL = "https://github.com/login/device/code";
export const COPILOT_TOKEN_URL = "https://github.com/login/oauth/access_token";
// shortcut: client id is the public OAuth app id used for device flow; refresh/inference endpoints in docs/protocols.md
export const COPILOT_CLIENT_ID = "Iv1.b507a08c87ecfe98";
export const COPILOT_CHAT_URL = "https://api.githubcopilot.com/chat/completions";

export interface DeviceCode { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number; }
export async function startDeviceFlow(fetchImpl: Fetch): Promise<DeviceCode> {
  const r = await fetchImpl(COPILOT_DEVICE_CODE_URL, {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: COPILOT_CLIENT_ID, scope: "read:user" }),
  });
  if (!r.ok) throw new ProviderError("network", `device flow failed (${r.status})`, r.status);
  return r.json() as Promise<DeviceCode>;
}
export async function pollDeviceToken(fetchImpl: Fetch, device: DeviceCode, signal?: AbortSignal): Promise<string> {
  const deadline = Date.now() + device.expires_in * 1000;
  let interval = device.interval * 1000;
  for (;;) {
    if (Date.now() > deadline) throw new ProviderError("auth", "device authorization expired; re-run /login");
    await new Promise((r) => setTimeout(r, interval));
    if (signal?.aborted) throw new ProviderError("network", "login interrupted");
    const r = await fetchImpl(COPILOT_TOKEN_URL, {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: COPILOT_CLIENT_ID, device_code: device.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
    });
    const j = await r.json() as any;
    if (j.access_token) return j.access_token as string;
    if (j.error === "authorization_pending") continue;
    if (j.error === "slow_down") { interval += 5000; continue; }
    if (j.error === "access_denied") throw new ProviderError("auth", "device authorization denied");
    if (j.error === "expired_token") throw new ProviderError("auth", "device code expired; re-run /login");
    throw new ProviderError("auth", `device flow error: ${j.error ?? r.status}`);
  }
}

// --- OpenCode Zen / Go (hosted API keys, OpenAI-compatible) ---
// Bases verified against @opencode/cli binary strings (2026-12-07): auth reads $OPENCODE_API_KEY,
// Zen = default inference host, Go = /go host, both OpenAI-compatible under /openai/v1.
export const ZEN_DEFAULT_BASE = "https://opencode.ai/inference/openai/v1";
export const GO_DEFAULT_BASE = "https://opencode.ai/inference/go/openai/v1";
// Local default verified live 2026-12-07: Unsloth Studio at localhost:8888, OpenAI-compatible /v1.
export const UNSLOTH_DEFAULT_BASE = "http://localhost:8888/v1";
export function bearerHeaders(apiKey: string): Record<string, string> {
  return { authorization: `Bearer ${apiKey}` };
}
export function zenGoHeaders(apiKey: string): Record<string, string> {
  return { authorization: `Bearer ${apiKey}` };
}
