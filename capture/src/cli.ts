/**
 * Argument parsing and usage text for the `brainbag` capture CLI.
 *
 * Pure and side-effect free so the bin entry (index.ts) stays a thin
 * dispatcher and sibling PRs (classifier, inbox, poller wiring) can build
 * on the same seam.
 */

export type Parsed =
  | { kind: "capture"; text: string }
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string };

/** Usage text, printed for --help and alongside every parse error. */
export function usage(): string {
  return [
    "brainbag — any thought filed as a well-formed note in under five seconds",
    "",
    "Usage:",
    '  brainbag capture "Met Anna about the pricing rewrite"',
    "  brainbag --help",
    "  brainbag --version",
    "",
    "Commands:",
    "  capture <text>  Classify, template, and file a thought (or inbox it)",
  ].join("\n");
}

/**
 * Parse argv into a command. Never throws: anything malformed comes back as
 * { kind: "error" } so the entry point can print it and exit non-zero.
 */
export function parseArgs(argv: readonly string[]): Parsed {
  const first = argv[0];
  if (first === undefined) {
    return { kind: "error", message: "no command given" };
  }
  if (first === "--help" || first === "-h") {
    return { kind: "help" };
  }
  if (first === "--version" || first === "-V") {
    return { kind: "version" };
  }
  if (first === "capture") {
    const text = argv
      .slice(1)
      .join(" ")
      .trim();
    if (text.length === 0) {
      return {
        kind: "error",
        message: 'capture needs text: brainbag capture "..."',
      };
    }
    return { kind: "capture", text };
  }
  return { kind: "error", message: `unknown command "${first}"` };
}
