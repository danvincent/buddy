import { describe, expect, test } from "bun:test";
import { GLYPHS, MAX_CHANGE, MAX_CWD, renderPrompt, shortenChange, shortenCwd, type RenderPromptInput } from "../src/prompt.js";

const ESC = "\x1b";
const RESET = `${ESC}[0m`;
const base: RenderPromptInput = {
  style: "minimal", mode: "plan", agent: "propose", selectedChange: null,
  cwd: "/home/daniel/src/buddy", home: "/home/daniel", jobCount: 0, color: true,
};
const input = (o: Partial<RenderPromptInput> = {}): RenderPromptInput => ({ ...base, ...o });
const hasPUA = (s: string) => /[\uE000-\uF8FF]/.test(s);

describe("prompt styles and TTY gate", () => {
  test("default/plain returns exact legacy bytes on TTY and non-TTY", () => {
    for (const color of [true, false]) {
      expect(renderPrompt(input({ style: "plain", color }))).toBe("buddy(plan)> ");
      expect(renderPrompt(input({ style: "plain", mode: "do", color }))).toBe("buddy(do)> ");
    }
  });
  test("non-TTY returns legacy bytes for every style, no ANSI or glyphs", () => {
    for (const style of ["plain", "minimal", "powerline", "nerd"] as const) {
      const out = renderPrompt(input({ style, color: false }));
      expect(out).toBe("buddy(plan)> ");
      expect(out).not.toContain(ESC);
      expect(hasPUA(out)).toBe(false);
    }
  });
  test("each styled mode ends in the ❯ separator on one line", () => {
    for (const style of ["minimal", "powerline", "nerd"] as const) {
      const out = renderPrompt(input({ style }));
      expect(out.endsWith("❯ ")).toBe(true);
      expect(out.includes("\n")).toBe(false);
    }
  });
});

describe("prompt blocks", () => {
  test("minimal: PROPOSE agent label, shortened cwd, separator; no other glyph codepoints", () => {
    const out = renderPrompt(input({ style: "minimal" }));
    expect(out).toContain("PROPOSE");
    expect(out).toContain("~/src/buddy");
    expect(out).not.toContain("PLAN");
    expect(out).not.toContain("DO");
    expect(hasPUA(out)).toBe(false);
  });
  test("block order: agent label, change, cwd, jobs only when set/active", () => {
    const out = renderPrompt(input({ style: "powerline", agent: "apply", selectedChange: "add-glyph-prompt", jobCount: 2 }));
    const idx = (s: string) => out.indexOf(s);
    expect(idx("APPLY")).toBeLessThan(idx("add-glyph-prompt"));
    expect(idx("add-glyph-prompt")).toBeLessThan(idx("~/src/buddy"));
    expect(idx("~/src/buddy")).toBeLessThan(idx("\x1b[33m2\x1b[0m")); // job block; "2" alone also occurs in the model color code
    expect(idx("\x1b[33m2\x1b[0m")).toBeLessThan(idx("❯"));
    const without = renderPrompt(input({ style: "powerline" }));
    expect(without).not.toContain("add-glyph-prompt");
    expect(without).not.toContain("jobs");
  });
  test("distinct colors with a reset after every color span", () => {
    const out = renderPrompt(input({ style: "minimal", selectedChange: "c", jobCount: 1 }));
    const opens = (out.match(/\x1b\[\d+m/g) ?? []).filter((c) => c !== RESET);
    const resets = out.match(/\x1b\[0m/g) ?? [];
    expect(opens.length).toBe(resets.length); // one reset per color span, none leftover
    expect(new Set(opens).size).toBe(4);
    for (const span of out.split(RESET).slice(0, -1)) expect(span).toContain(ESC);
  });
  test("state does not alter bytes and no secrets/model text can appear", () => {
    const s1 = renderPrompt(input({ style: "powerline", state: "working" }));
    const s2 = renderPrompt(input({ style: "powerline", state: "error" }));
    expect(s1).toBe(s2);
    const secret = "sk-secret-123456";
    const out = renderPrompt(input({ style: "nerd", cwd: `/tmp/${secret}`, selectedChange: secret }));
    expect(out).not.toContain(secret); // bounded truncation keeps only tail? check separately
  });
});

describe("provider/model block", () => {
  const pair = { provider: "copilot", model: "gpt-4.1" };
  test("minimal shows the active pair with its own color and reset", () => {
    const out = renderPrompt(input({ style: "minimal", model: pair }));
    expect(out).toContain("copilot:gpt-4.1");
    expect(out).toContain(`${ESC}[32mcopilot:gpt-4.1${RESET}`); // green span, reset after
    expect(out).not.toContain("PLAN");
    expect(hasPUA(out)).toBe(false);
  });
  test("block order is agent, change, model, cwd, jobs, separator", () => {
    const out = renderPrompt(input({ style: "powerline", agent: "apply", selectedChange: "add-glyph-prompt", model: pair, jobCount: 2 }));
    const idx = (t: string) => out.indexOf(t);
    expect(idx("APPLY")).toBeLessThan(idx("add-glyph-prompt"));
    expect(idx("add-glyph-prompt")).toBeLessThan(idx("copilot:gpt-4.1"));
    expect(idx("copilot:gpt-4.1")).toBeLessThan(idx("~/src/buddy"));
    expect(idx("~/src/buddy")).toBeLessThan(idx("\x1b[33m2\x1b[0m")); // job block; "2" alone also occurs in the model color code
    expect(idx("\x1b[33m2\x1b[0m")).toBeLessThan(idx("❯"));
  });
  test("plain and non-TTY stay byte-identical even with a model present", () => {
    for (const color of [true, false]) {
      const plain = renderPrompt(input({ style: "plain", color, model: pair }));
      expect(plain).toBe("buddy(plan)> ");
      expect(plain).not.toContain("copilot");
    }
    for (const style of ["minimal", "powerline", "nerd"] as const) {
      const out = renderPrompt(input({ style, color: false, model: pair }));
      expect(out).toBe("buddy(plan)> ");
      expect(out).not.toContain(ESC);
      expect(out).not.toContain("copilot:gpt-4.1");
    }
  });
  test("secret-bearing and oversized model strings are redacted and bounded", () => {
    const secretOut = renderPrompt(input({ style: "minimal", model: { provider: "copilot", model: "sk-abc123def456" } }));
    expect(secretOut).not.toContain("sk-abc123def456");
    expect(secretOut).toContain("[REDACTED]");

    const long = "m".repeat(80);
    const bounded = shortenChange(`copilot:${long}`);
    expect(bounded.length).toBe(MAX_CHANGE);
    expect(bounded.includes("…")).toBe(true);
    const out = renderPrompt(input({ style: "minimal", model: { provider: "copilot", model: long } }));
    expect(out).toContain(bounded);
    expect(out).not.toContain(long);
    const modelSpan = out.split(RESET)[1].replace(/\x1b\[\d+m/, "").trim();
    expect(modelSpan.length).toBeLessThanOrEqual(MAX_CHANGE);
  });
});

describe("styled agent labels", () => {
  test("default styled render reads PROPOSE with no legacy mode label", () => {
    const out = renderPrompt(input({ style: "minimal" }));
    expect(out).toContain("PROPOSE");
    expect(out).not.toContain("PLAN");
    expect(out).not.toContain("DO");
  });
  test("each agent id renders its uppercase label and never PLAN/DO", () => {
    const agents = [["explore", "EXPLORE"], ["propose", "PROPOSE"], ["update", "UPDATE"], ["apply", "APPLY"]] as const;
    for (const [agent, label] of agents) {
      const out = renderPrompt(input({ style: "minimal", agent }));
      expect(out).toContain(label);
      expect(out).not.toContain("PLAN");
      expect(out).not.toContain("DO");
    }
  });
  test("plain and non-TTY stay byte-identical regardless of agent", () => {
    for (const agent of ["explore", "propose", "update", "apply"] as const) {
      expect(renderPrompt(input({ style: "plain", agent }))).toBe("buddy(plan)> ");
      expect(renderPrompt(input({ style: "plain", agent, mode: "do" }))).toBe("buddy(do)> ");
      for (const style of ["minimal", "powerline", "nerd"] as const)
        expect(renderPrompt(input({ style, agent, color: false }))).toBe("buddy(plan)> ");
    }
  });
});

describe("glyph isolation", () => {
  test("nerd emits PUA glyphs; glyphs:false emits same labels without PUA", () => {
    const on = renderPrompt(input({ style: "nerd", selectedChange: "chg", jobCount: 1 }));
    const off = renderPrompt(input({ style: "nerd", selectedChange: "chg", jobCount: 1, glyphs: false }));
    expect(hasPUA(on)).toBe(true);
    for (const g of [GLYPHS.mode, GLYPHS.change, GLYPHS.cwd, GLYPHS.jobs]) expect(on).toContain(g);
    expect(hasPUA(off)).toBe(false);
    expect(off.replace(/\s+/g, "").replace(/\x1b\[\d+m/g, "")).toBe(on.replace(/\s+/g, "").replace(/\x1b\[\d+m/g, "").replace(/[\uE000-\uF8FF]/g, ""));
  });
  test("minimal and powerline never emit PUA codepoints", () => {
    for (const style of ["minimal", "powerline"] as const) {
      expect(hasPUA(renderPrompt(input({ style, selectedChange: "c", jobCount: 3 })))).toBe(false);
    }
  });
});

describe("bounded dynamic content", () => {
  test("home abbreviation and cwd capped at 40 chars keeping final component", () => {
    expect(shortenCwd("/home/daniel/src/buddy", "/home/daniel")).toBe("~/src/buddy");
    expect(shortenCwd("/home/daniel", "/home/daniel")).toBe("~");
    expect(shortenCwd("/other/path", "/home/daniel")).toBe("/other/path");
    const deep = "/home/daniel/" + "a/".repeat(30) + "final";
    const short = shortenCwd(deep, "/home/daniel");
    expect(short.length).toBeLessThanOrEqual(MAX_CWD);
    expect(short.startsWith("~")).toBe(true);
    expect(short.endsWith("final")).toBe(true);
    expect(short.includes("…")).toBe(true);
  });
  test("change names truncated with ellipsis to 24 chars", () => {
    expect(shortenChange("short")).toBe("short");
    const long = "x".repeat(80);
    const short = shortenChange(long);
    expect(short.length).toBe(MAX_CHANGE);
    expect(short.includes("…")).toBe(true);
    const out = renderPrompt(input({ style: "minimal", selectedChange: long }));
    expect(out).toContain(short);
    expect(out).not.toContain(long);
  });
  test("rendered cwd block is within the cap", () => {
    const deep = "/home/daniel/" + "a/".repeat(40) + "final";
    const out = renderPrompt(input({ style: "minimal", cwd: deep }));
    const cwdSpan = out.split(RESET)[2].replace(/\x1b\[\d+m/, "");
    expect(cwdSpan.length).toBeLessThanOrEqual(MAX_CWD);
  });
});
