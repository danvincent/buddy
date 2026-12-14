import { redactSecrets, type AgentId, type PromptStyle } from "./config.js";
import type { Mode } from "./status.js";

/** Nerd Font private-use-area codepoints, isolated to the `nerd` style. */
export const GLYPHS = {
  mode: "\uf0e7",     // nf-oct-terminal
  change: "\uf07b",   // nf-oct-folder
  cwd: "\uf07c",      // nf-oct-folder_open
  jobs: "\uf085",     // nf-oct-cog
  model: "\uf0e7",    // nf-oct-terminal — reuse the existing glyph; no new font codepoint
  separator: "\u276f", // ❯ (not PUA; shared by all styled modes)
} as const;

const RESET = "\x1b[0m";
const COLORS = {
  mode: "\x1b[36m",   // cyan
  change: "\x1b[35m", // magenta
  cwd: "\x1b[34m",    // blue
  jobs: "\x1b[33m",   // yellow
  model: "\x1b[32m",  // green
} as const;

export const MAX_CWD = 40;
export const MAX_CHANGE = 24;

export interface RenderPromptInput {
  style: PromptStyle;
  mode: Mode;
  /** Agent identity; the sole source of the styled label. Styled renders must supply it; plain/piped bytes unchanged. */
  agent?: AgentId;
  selectedChange?: string | null;
  /** Active agent's resolved provider/model pair; rendered only in styled TTY output. */
  model?: { provider: string; model: string };
  cwd: string;
  home: string;
  jobCount: number;
  state?: string;
  /** TTY/color gate. When false the plain bytes are returned unchanged. */
  color: boolean;
  /** Emit Nerd Font codepoints (only consulted for style `nerd`). */
  glyphs?: boolean;
}

export function shortenCwd(cwd: string, home: string, max = MAX_CWD): string {
  let s = cwd;
  let underHome = false;
  const base = home.replace(/\/$/, "");
  if (base && (s === base || s.startsWith(base + "/"))) {
    s = "~" + s.slice(base.length);
    underHome = true;
  }
  s = redactSecrets(s);
  if (s.length <= max) return s;
  // Preserve the final component; keep the `~` anchor when under home and
  // collapse the intervening path with a leading ellipsis.
  const parts = s.split("/");
  const last = parts[parts.length - 1];
  const middle = underHome ? "~/…/" : "…/";
  const avail = Math.max(1, max - middle.length);
  const tail = last.length > avail ? last.slice(last.length - avail) : last;
  return middle + tail;
}

export function shortenChange(name: string, max = MAX_CHANGE): string {
  const s = redactSecrets(name);
  return s.length <= max ? s : "…" + s.slice(s.length - (max - 1));
}

/** Render the REPL prompt. Plain style and non-TTY always return legacy bytes. */
export function renderPrompt(input: RenderPromptInput): string {
  const { style, mode, color } = input;
  if (style === "plain" || !color) return `buddy(${mode})> `;
  const useGlyphs = style === "nerd" && (input.glyphs ?? true);
  const icon = (key: keyof typeof GLYPHS) => (useGlyphs ? GLYPHS[key] + " " : "");
  const block = (key: keyof typeof COLORS, text: string) => `${COLORS[key]}${icon(key)}${text}${RESET}`;
  const blocks: string[] = [];
  const label = input.agent ? input.agent.toUpperCase() : "";
  blocks.push(block("mode", label));
  if (input.selectedChange) blocks.push(block("change", shortenChange(input.selectedChange)));
  // Reuse the change-name path: redactSecrets + the same 24-char dynamic-content cap.
  if (input.model) blocks.push(block("model", shortenChange(`${input.model.provider}:${input.model.model}`)));
  blocks.push(block("cwd", shortenCwd(input.cwd, input.home)));
  if ((input.jobCount ?? 0) > 0) blocks.push(block("jobs", String(input.jobCount)));
  return `${blocks.join(" ")} ${GLYPHS.separator} `;
}
