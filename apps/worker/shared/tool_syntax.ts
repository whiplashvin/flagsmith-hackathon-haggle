// Leaked tool-call text detection, shared by the worker's LLM node and apps/sim.
// No LiveKit imports, so the text-only harness can use it.

/**
 * Tool-call syntax the model sometimes writes as plain text, e.g.
 * "Goodbye. to=functions.end_call". From the first of these, the rest of the
 * reply is dropped. Matched case-insensitively.
 */
const TRIGGERS = [
  "to=functions.",
  "functions.finalize_deal",
  "functions.end_call",
  "<|", // chat-format control tokens such as <|call|>
];

/**
 * Streaming filter: text arrives in small chunks, so a trigger can be split
 * across chunks ("to=fun" + "ctions."). Any trailing text that could be the
 * start of a trigger is held back until the next chunk decides it.
 */
export class ToolSyntaxFilter {
  private held = "";
  private cut = false;
  private dropped = ""; // removed text, kept (bounded) to tell which tool leaked
  private passed = false; // whether any real text was let through

  /** Feed a chunk; returns the text that is safe to pass on now. */
  push(text: string): string {
    if (this.cut) {
      if (this.dropped.length < 200) this.dropped += text;
      return "";
    }
    const out = this.scan(text);
    if (out.trim()) this.passed = true;
    return out;
  }

  private scan(text: string): string {
    const buf = this.held + text;
    const lower = buf.toLowerCase();

    let idx = -1;
    for (const t of TRIGGERS) {
      const i = lower.indexOf(t);
      if (i !== -1 && (idx === -1 || i < idx)) idx = i;
    }
    if (idx !== -1) {
      this.cut = true;
      this.held = "";
      this.dropped = buf.slice(idx);
      return buf.slice(0, idx);
    }

    const hold = partialTriggerAtEnd(lower);
    this.held = buf.slice(buf.length - hold);
    return buf.slice(0, buf.length - hold);
  }

  /** End of the reply: release held text that turned out to be harmless. */
  flush(): string {
    const out = this.cut ? "" : this.held;
    this.held = "";
    if (out.trim()) this.passed = true;
    return out;
  }

  /** True once leaked tool-call text was found and removed. */
  get removed(): boolean {
    return this.cut;
  }

  /** True if any real (non-leaked) text was passed on in this reply. */
  get spoke(): boolean {
    return this.passed;
  }

  /** Name of the leaked tool, e.g. "end_call", if it can be read. */
  get leakedTool(): string | null {
    if (!this.cut) return null;
    return /functions\.([a-z_]+)/i.exec(this.dropped)?.[1]?.toLowerCase() ?? null;
  }
}

/** Length of the longest suffix of `lower` that is the start of a trigger. */
function partialTriggerAtEnd(lower: string): number {
  let best = 0;
  for (const t of TRIGGERS) {
    for (let n = Math.min(t.length - 1, lower.length); n > best; n--) {
      if (lower.endsWith(t.slice(0, n))) {
        best = n;
        break;
      }
    }
  }
  return best;
}
