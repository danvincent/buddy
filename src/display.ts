import type { JobView } from "./conversation.js";

// Inline session display. Plain text only — no cursor movement, no alternate
// screen — so piped output is identical to interactive output (11.3). History
// always keeps full text; these functions only shape what is shown.
/** Kept for compatibility; job blocks are now rolled up to a single line. */
export const EXCERPT_LINES = 8;

// Origin colors: user white, model light blue, command light gray.
// ANSI is emitted only when color is explicitly enabled (TTY in production,
// explicit flag in tests); piped output stays byte-identical plain text.
export type Origin = "user" | "model" | "command";
const CODES: Record<Origin, string> = { user: "\x1b[37m", model: "\x1b[94m", command: "\x1b[90m" };
const RESET = "\x1b[0m";
export function paint(text: string, origin: Origin, color: boolean): string {
  if (!color || !text) return text;
  return `${CODES[origin]}${text}${RESET}`;
}
export function supportsColor(stream: { isTTY?: boolean } = process.stdout): boolean {
  return !!stream.isTTY && !process.env.NO_COLOR;
}

/**
 * One choke point for screen writes. Every discrete item is emitted as a block
 * with exactly one blank line before it; only seam CR/LF at a block's edges are
 * removed, so blank lines *inside* an answer are preserved. Streamed prose is
 * grouped into one block: held-back trailing newlines become the seam, so a
 * chunk boundary never adds a second blank line.
 */
export class ScreenWriter {
  private wrote = false;
  private streamOpen = false;
  private seam = "";

  constructor(private readonly write: (text: string) => void) {}

  /** Emit one discrete block. Trims seam whitespace only; never rewrites printed lines. */
  emit(block: string): void {
    const text = block.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
    if (!text) return;
    const prefix = !this.wrote ? "" : this.streamOpen ? "\n\n" : "\n";
    this.write(prefix + text + "\n");
    this.wrote = true;
    this.streamOpen = false;
    this.seam = "";
  }

  /** Append a streamed prose chunk to the currently open block. */
  streamProse(chunk: string): void {
    if (!chunk) return;
    const first = !this.streamOpen;
    const text = first ? chunk.replace(/^[\r\n]+/, "") : chunk;
    const body = text.replace(/[\r\n]+$/, "");
    const trailing = /[\r\n]*$/.exec(text)![0];
    if (body) {
      const prefix = first ? (!this.wrote ? "" : "\n") : this.seam;
      this.write(prefix + body);
      this.wrote = true;
      this.streamOpen = true;
      this.seam = trailing;
    } else if (!first) {
      this.seam += trailing;
    }
  }

  /** Separate the last output block from a prompt written separately (readline). */
  separate(): void {
    if (!this.wrote) return;
    this.write(this.streamOpen ? "\n\n" : "\n");
    this.wrote = true;
    this.streamOpen = false;
    this.seam = "";
  }
}

/**
 * Compact, subdued job roll-up: state (including terminal exit info), line/byte
 * counts, log path and a `bash read <pid>` hint. No body lines are printed; the
 * full text stays in the private log, the `[jobs]` history observation and the
 * turn result.
 */
export function formatJobBlock(v: JobView): string {
  const lines = v.bytes ? v.bytes.split("\n").length : 0;
  const bytes = Buffer.byteLength(v.bytes) + v.omitted;
  const state = `${v.state}${v.exitCode !== null ? ` exit=${v.exitCode}` : ""}`;
  return `[bash ${v.op} pid=${v.pid} ${state} · ${lines} lines, ${bytes} bytes · log ${v.logPath} · bash read ${v.pid}]`;
}

export interface TurnMetrics {
  inTok?: number; outTok?: number; estimated: boolean;
  elapsedMs: number; activeJobs: number;
}

function fmt(n: number | undefined): string {
  if (n === undefined) return "?";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
}

export function formatMetrics(m: TurnMetrics): string {
  const rate = m.outTok !== undefined && m.elapsedMs > 0
    ? ` · ${Math.round(m.outTok / (m.elapsedMs / 1000))} tok/s` : "";
  const est = m.estimated ? " (est)" : "";
  return `[tokens ↑${fmt(m.inTok)} ↓${fmt(m.outTok)}${est}${rate} · ${(m.elapsedMs / 1000).toFixed(1)}s · ${m.activeJobs} job(s)]`;
}

/** Best-effort, non-executing classification of a bash call for the screen line.
 * status/read/cancel only inspect state → read; execute writes files → edit,
 * otherwise → run. Never runs, resolves or parses the command's output. */
export type BashClass = "read" | "edit" | "run";
const WRITE_WORDS = /\b(?:tee|rm|rmdir|mv|cp|mkdir|touch|chmod|chown|dd|truncate|install|ln)\b/i;
const INPLACE_SED = /\bsed\b[^|;&]*\s--?[a-z]*i/i;
// Redirection outside quotes/heredocs: > or >> (not comparisons/flags); heredocs
// are covered by <<. Strip quoted spans first so echo 'a > b' stays a run.
const REDIRECTION = /(?<!=)>>?(?!=)/;
const HEREDOC = /<</;
function stripQuoted(s: string): string {
  return s.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, " ");
}
export function classifyBash(operation: string, command?: string): BashClass {
  if (operation === "status" || operation === "read" || operation === "cancel") return "read";
  if (operation !== "execute") return "run";
  const c = stripQuoted(command ?? "");
  return WRITE_WORDS.test(c) || INPLACE_SED.test(c) || HEREDOC.test(c) || REDIRECTION.test(c) ? "edit" : "run";
}

export interface ToolLineOpts { label: string; detail?: string; now?: Date; }
export interface TokenLineOpts { inTok?: number; outTok?: number; estimated: boolean; now?: Date; }

function stamp(now?: Date): string {
  return `[${(now ?? new Date()).toISOString()}]`;
}
function tok(n: number | undefined): string {
  return n === undefined ? "?" : `${n}`;
}

/** One fixed-vocabulary screen line per tool call; no model text or output body. */
export function formatToolLine(o: ToolLineOpts): string {
  const detail = o.detail ? ` ${o.detail}` : "";
  return `${stamp(o.now)} ${o.label}${detail}`;
}

/** One compact token line per round; omits tok/s, elapsed and job count. */
export function formatTokenLine(o: TokenLineOpts): string {
  return `${stamp(o.now)} tokens ↑${tok(o.inTok)} ↓${tok(o.outTok)}${o.estimated ? " (est)" : ""}`;
}

// --- Transient loading indicator (TTY only) ---
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPINNER_DELAY_MS = 150;
const SPINNER_TICK_MS = 90;

/**
 * A transient in-place loading indicator while an answer is being buffered.
 * Only the current (transient) line is rewritten; it is fully erased before the
 * answer block is emitted, so no written scrollback line is ever changed.
 * Piped/non-TTY streams receive no spinner bytes at all.
 */
export class LoadingSpinner {
  private delay?: ReturnType<typeof setTimeout>;
  private tick?: ReturnType<typeof setInterval>;
  private active = false;
  private frameIndex = 0;
  private width = 0;

  constructor(private readonly write: (text: string) => void) {}

  start(enabled: boolean): void {
    if (!enabled || this.active || this.delay) return;
    this.delay = setTimeout(() => {
      this.delay = undefined;
      this.active = true;
      this.draw();
      this.tick = setInterval(() => this.draw(), SPINNER_TICK_MS);
    }, SPINNER_DELAY_MS);
  }

  private draw(): void {
    const glyph = SPINNER_FRAMES[this.frameIndex++ % SPINNER_FRAMES.length]!;
    const line = glyph;
    this.write(`\r${line}`);
    this.width = line.length;
  }

  stop(): void {
    if (this.delay) { clearTimeout(this.delay); this.delay = undefined; }
    if (this.tick) { clearInterval(this.tick); this.tick = undefined; }
    if (this.active) {
      this.write(`\r${" ".repeat(this.width)}\r`);
      this.active = false;
      this.width = 0;
    }
  }
}

// --- Bounded, inert markdown styling for assistant text on screen ---
const BOLD = "\x1b[1m";
const ITALIC = "\x1b[3m";
const MAX_MARKDOWN_IN = 64 * 1024;
const MAX_MARKDOWN_OUT = 256 * 1024;

/** Remove model-supplied ESC/ANSI/control bytes; keep only text, spaces, \n and \t. */
function inertText(s: string): string {
  return s
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "") // OSC … BEL / ST
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")            // CSI … final byte
    .replace(/\x1b[@-Z\\-_]/g, "")                        // other ESC Fe sequences
    .replace(/[\x00-\x08\x0b-\x0d\x0e-\x1f\x7f]/g, "")   // C0/DEL except \t and \n
    .replace(/\x1b/g, "");                                // any leftover bare ESC
}

/** Inline spans: code (gray), bold and italic (intensity). Unknown syntax passes through. */
function inlineMarkdown(s: string): string {
  const re = /(`[^`\n]+`)|(\*\*([^*\n]+)\*\*)|(\*([^*\n]+)\*)/g;
  let out = "", last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out += CODES.model + s.slice(last, m.index) + RESET;
    if (m[1] !== undefined) out += CODES.command + m[1] + RESET;
    else if (m[2] !== undefined) out += CODES.model + BOLD + m[3] + RESET;
    else out += CODES.model + ITALIC + m[5] + RESET;
    last = re.lastIndex;
  }
  if (last < s.length) out += CODES.model + s.slice(last) + RESET;
  return out;
}

/**
 * Render a simple, deterministic subset of markdown using the existing ANSI
 * vocabulary. Pure: the source text is never mutated or executed, history and
 * turn results are untouched, and `color: false` returns the raw text (piped
 * parity). Input/output are hard-capped; control content is stripped first.
 */
export function renderMarkdown(text: string, color: boolean): string {
  if (!color || !text) return text; // piped/plain output is byte-identical raw text
  const src = inertText(text).slice(0, MAX_MARKDOWN_IN);
  let inFence = false;
  const parts: string[] = [];
  for (const line of src.split("\n")) {
    if (/^\s*```/.test(line)) {
      parts.push(CODES.command + line + RESET);
      inFence = !inFence;
      continue;
    }
    if (inFence) { parts.push(CODES.command + line + RESET); continue; }
    if (/^\s*#{1,6}\s+/.test(line)) { parts.push(CODES.model + BOLD + line + RESET); continue; }
    const list = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/.exec(line);
    if (list) {
      parts.push(CODES.model + BOLD + list[1] + list[2] + RESET + inlineMarkdown(list[3] + list[4]));
      continue;
    }
    parts.push(inlineMarkdown(line));
  }
  const out = parts.join("\n");
  return out.length > MAX_MARKDOWN_OUT ? CODES.model + src + RESET : out; // bounded fallback
}
