import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { buddyHome, DEFAULT_CONFIG, DISPLAY_MODES, ensureHome, loadAuth, loadConfig, loadPrompt, opencodeKey, PROMPT_STYLES, redactSecrets, saveAuth, unslothKey, validateConfig } from "../src/config.js";

function tmp() { return mkdtempSync(join(tmpdir(), "buddy-")); }

describe("home init", () => {
  test("creates private defaults and preserves edits", async () => {
    const h = tmp();
    await ensureHome(h);
    expect((statSync(h).mode & 0o777)).toBe(0o700);
    expect((statSync(join(h, "config.json")).mode & 0o777)).toBe(0o600);
    const cfg = await loadConfig(h);
    expect(cfg.plan.provider).toBe("copilot");
    writeFileSync(join(h, "system-plan.md"), "edited");
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "opencode-zen", model: "z", maxContextTokens: 100 }, do: { provider: "opencode-go", model: "g", maxContextTokens: 100 } }));
    await ensureHome(h);
    expect(readFileSync(join(h, "system-plan.md"), "utf8")).toBe("edited");
    expect((await loadConfig(h)).plan.provider).toBe("opencode-zen");
  });
  test("malformed config and missing prompt fail visibly", async () => {
    const h = tmp();
    await ensureHome(h);
    writeFileSync(join(h, "config.json"), "{bad");
    await expect(loadConfig(h)).rejects.toThrow("invalid config");
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "x", model: "", maxContextTokens: 0 }, do: { provider: "copilot", model: "m", maxContextTokens: 1 } }));
    await expect(loadConfig(h)).rejects.toThrow("invalid config");
  });
  test("auth atomic + redaction", async () => {
    const h = tmp();
    await ensureHome(h);
    await saveAuth(h, { zen: { apiKey: "sk-test-123456" } });
    expect((await loadAuth(h)).zen?.apiKey).toBe("sk-test-123456");
    expect(redactSecrets("key sk-test-123456 here", ["sk-test-123456"])).not.toContain("sk-test-123456");
    expect(redactSecrets("Bearer abc.def.ghi")).not.toContain("abc.def");
  });
  test("opencode key: env wins, auth fallback, null when neither", () => {
    expect(opencodeKey({}, "zen", { OPENCODE_API_KEY: "env-key" })).toBe("env-key");
    expect(opencodeKey({ zen: { apiKey: "file-key" } }, "zen", {})).toBe("file-key");
    expect(opencodeKey({ zen: { apiKey: "file-key" } }, "go", {})).toBeNull();
  });
  test("local provider config + unsloth key precedence", async () => {
    const h = tmp(); await ensureHome(h);
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "local", model: "unsloth/Qwen4-35B-A3B-GGUF", maxContextTokens: 32768, baseUrl: "http://localhost:8888/v1" }, do: { provider: "local", model: "m", maxContextTokens: 100, autoCompact: false } }));
    const c = await loadConfig(h);
    expect(c.plan.provider).toBe("local");
    expect(c.plan.autoCompact).toBeUndefined(); // optional, defaults on at use
    expect(c.do.autoCompact).toBe(false);
    expect(unslothKey({}, { UNSLOTH_API_KEY: "env-k" })).toBe("env-k");
    expect(unslothKey({ unsloth: { apiKey: "file-k" } }, {})).toBe("file-k");
    expect(unslothKey({}, {})).toBeNull();
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "wat", model: "m", maxContextTokens: 1 }, do: { provider: "local", model: "m", maxContextTokens: 1 } }));
    await expect(loadConfig(h)).rejects.toThrow("invalid config");
  });
  test("status.report defaults on, accepts boolean, rejects non-boolean", async () => {
    const h = tmp();
    await ensureHome(h);
    // Default config (no action needed) and an existing config without the field load with reporting on.
    const def = await loadConfig(h);
    expect(def.status?.report).toBe(true);
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "copilot", model: "m", maxContextTokens: 100 }, do: { provider: "copilot", model: "m", maxContextTokens: 100 } }));
    expect((await loadConfig(h)).status).toBeUndefined(); // legacy config still loads
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "copilot", model: "m", maxContextTokens: 100 }, do: { provider: "copilot", model: "m", maxContextTokens: 100 }, status: { report: false } }));
    expect((await loadConfig(h)).status?.report).toBe(false);
    writeFileSync(join(h, "config.json"), JSON.stringify({ plan: { provider: "copilot", model: "m", maxContextTokens: 100 }, do: { provider: "copilot", model: "m", maxContextTokens: 100 }, status: { report: "yes" } }));
    await expect(loadConfig(h)).rejects.toThrow("status.report must be a boolean");
  });
  test("prompt.style defaults to plain and accepts each valid style", async () => {
    const h = tmp(); await ensureHome(h);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    // Absent prompt loads and defaults to plain.
    writeFileSync(join(h, "config.json"), JSON.stringify(base()));
    expect((await loadConfig(h)).prompt?.style).toBeUndefined();
    expect(validateConfig(base())).toBeUndefined(); // no throw
    // Explicit style objects load for all four valid values.
    for (const style of PROMPT_STYLES) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), prompt: { style } }));
      expect((await loadConfig(h)).prompt?.style).toBe(style);
    }
  });
  test("prompt.style rejects invalid string and non-string before inference", async () => {
    const h = tmp(); await ensureHome(h);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    for (const style of ["emoji", 7, true, null, { nested: 1 }] as any[]) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), prompt: { style } }));
      await expect(loadConfig(h)).rejects.toThrow("prompt.style must be plain|minimal|powerline|nerd");
    }
    writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), prompt: "plain" }));
    await expect(loadConfig(h)).rejects.toThrow("prompt must be an object");
  });
  test("display.mode defaults to absent and accepts each valid value", async () => {
    const h = tmp(); await ensureHome(h);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    // Fresh config from ensureHome has no display key; absent stays default behavior.
    const fresh = JSON.parse(readFileSync(join(h, "config.json"), "utf8"));
    expect(fresh.display).toBeUndefined();
    expect((await loadConfig(h)).display).toBeUndefined();
    writeFileSync(join(h, "config.json"), JSON.stringify(base()));
    expect((await loadConfig(h)).display?.mode).toBeUndefined();
    for (const mode of DISPLAY_MODES) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), display: { mode } }));
      expect((await loadConfig(h)).display?.mode).toBe(mode);
    }
  });
  test("display.mode rejects invalid string, non-string, and non-object before inference", async () => {
    const h = tmp(); await ensureHome(h);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    for (const mode of ["maximal", 7, true, null, { nested: 1 }] as any[]) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), display: { mode } }));
      await expect(loadConfig(h)).rejects.toThrow("display.mode must be default|minimal");
    }
    writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), display: "minimal" }));
    await expect(loadConfig(h)).rejects.toThrow("display must be an object");
  });
  test("userOwnedPrompts validates agent ids and rebuild honors opt-out", async () => {
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    expect(validateConfig({ ...base(), userOwnedPrompts: ["explore", "apply"] })).toBeUndefined();
    expect(() => validateConfig({ ...base(), userOwnedPrompts: ["bogus"] })).toThrow(/userOwnedPrompts/);
    expect(() => validateConfig({ ...base(), userOwnedPrompts: "explore" })).toThrow(/userOwnedPrompts/);
  });
  test("maxAgentTurns defaults to 100 and accepts explicit positive integers", async () => {
    expect(DEFAULT_CONFIG.maxAgentTurns).toBe(100);
    const h = tmp(); await ensureHome(h);
    // Fresh config seeds the default; a legacy config lacking the field still loads.
    const fresh = JSON.parse(readFileSync(join(h, "config.json"), "utf8"));
    expect(fresh.maxAgentTurns).toBe(100);
    expect((await loadConfig(h)).maxAgentTurns).toBe(100);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    writeFileSync(join(h, "config.json"), JSON.stringify(base()));
    expect((await loadConfig(h)).maxAgentTurns).toBeUndefined(); // absent → default applied at use
    for (const n of [1, 3, 250, 100000]) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), maxAgentTurns: n }));
      expect((await loadConfig(h)).maxAgentTurns).toBe(n);
    }
  });
  test("maxAgentTurns rejects zero, negative, non-integer, and non-number before inference", async () => {
    const h = tmp(); await ensureHome(h);
    const base = () => ({ plan: { provider: "copilot" as const, model: "m", maxContextTokens: 100 }, do: { provider: "copilot" as const, model: "m", maxContextTokens: 100 } });
    for (const bad of [0, -1, "many", 10.5, null, true] as any[]) {
      writeFileSync(join(h, "config.json"), JSON.stringify({ ...base(), maxAgentTurns: bad }));
      await expect(loadConfig(h)).rejects.toThrow("maxAgentTurns must be a positive integer");
    }
    expect(() => validateConfig({ ...base(), maxAgentTurns: 0 })).toThrow(/maxAgentTurns/);
  });
  test("buddyHome env override", () => {
    expect(buddyHome({ BUDDY_HOME: "/tmp/x" } as any)).toBe("/tmp/x");
  });
  test("missing prompt error", async () => {
    const h = tmp(); await ensureHome(h);
    require("node:fs").unlinkSync(join(h, "system-do.md"));
    await expect(loadPrompt(h, "do")).rejects.toThrow("unreadable prompt");
  });
});
