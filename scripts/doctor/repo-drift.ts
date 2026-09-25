// The repo-drift guard (spec verification table, "canonical-command drift
// guard"): install.sh and every configs/ template must pin the canonical
// server command verbatim, so the bash and Markdown sides cannot silently
// diverge from the TypeScript constant the checks and fixes read. Pure values
// in, violations out — the live test feeds the real repo tree, negative tests
// feed a deliberately edited template fixture and synthetic mutations; no fs
// here.
//
// Detection vocabulary: a "copy" of the command is any `uvx … basic-memory
// mcp` span in the token stream left after stripping JSON/TOML/Markdown/bash
// punctuation (so `"command": "uvx"` + `"args": […]` on adjacent lines and a
// bash `MCP_SERVER_CMD=(uvx …)` array both normalize to the same sequence).
// Prose that mentions uvx and basic-memory without reaching an `mcp` token is
// not a copy; `uv tool install basic-memory` is not a copy (no uvx). The span
// between the anchor and `mcp` must equal the canonical sequence exactly —
// trailing arguments after `mcp` are the live command-canonical check's job,
// not this guard's.

import { CANONICAL_SERVER_COMMAND } from "./matrix.ts";

/** A repo file as text, pathed repo-relative for violation messages. */
export interface RepoFile {
  path: string;
  content: string;
}

export type RepoDriftKind =
  /** A basic-memory `uvx` invocation that is not the canonical sequence. */
  | "drifted-command"
  /** A pinned file with no canonical occurrence anywhere in it. */
  | "missing-command";

export interface RepoDriftViolation {
  kind: RepoDriftKind;
  file: string;
  /** 1-based line of the offending span; 0 = file-level (nothing found). */
  line: number;
  message: string;
  /** The non-canonical token sequence, for drifted-command. */
  actual?: string;
}

/** Files a new template-style command copy would live in; see isPinnedPath. */
export const PINNED_INSTALL_SCRIPT = "install.sh";

/** ChatGPT connects over HTTPS to a hosted endpoint — no local stdio command
 * exists to pin (the matrix's mcp.chatgpt rows say the same). */
const EXEMPT_PATHS = new Set(["configs/chatgpt.md"]);

/** The canonical command as the guard's token stream must spell it. */
const CANONICAL_SEQUENCE = CANONICAL_SERVER_COMMAND.split(" ");

const ANCHOR = CANONICAL_SEQUENCE[0]; // uvx
const TARGET = "basic-memory";
const END = CANONICAL_SEQUENCE[CANONICAL_SEQUENCE.length - 1]; // mcp

/** How many tokens ahead of the anchor the span may reach. */
const MAX_WINDOW = 10;
/** How many lines down the span may continue (JSON command/args are adjacent). */
const MAX_LINE_GAP = 2;

/**
 * Characters that JSON/TOML/Markdown/bash put around command tokens but never
 * inside them. `=`, `.`, `/`, `-` stay: `--prerelease=allow` and paths like
 * `~/.local/bin/basic-memory` must survive as single tokens.
 */
const SPLIT_PATTERN = /[\s"'`,[\]{}()<>|&;:#*]/;

/** JSON/TOML keys and TOML's bare assignment — structure, not command words
 * (the flag's own `=` lives inside `--prerelease=allow`, one token). */
const STRUCTURAL_TOKENS = new Set(["command", "args", "="]);

function isPinnedPath(path: string): boolean {
  return (
    path === PINNED_INSTALL_SCRIPT ||
    (path.startsWith("configs/") && path.endsWith(".md") && !EXEMPT_PATHS.has(path))
  );
}

interface Token {
  text: string;
  line: number;
}

function tokenize(content: string): Token[] {
  const tokens: Token[] = [];
  content.split("\n").forEach((line, index) => {
    for (const text of line.split(SPLIT_PATTERN)) {
      if (text !== "") tokens.push({ text, line: index + 1 });
    }
  });
  return tokens;
}

function isCanonicalSequence(sequence: readonly string[]): boolean {
  return (
    sequence.length === CANONICAL_SEQUENCE.length &&
    sequence.every((token, index) => token === CANONICAL_SEQUENCE[index])
  );
}

/**
 * Every way the given files disagree with the canonical command: near-miss
 * invocations (drifted-command) and pinned files with no canonical copy at
 * all (missing-command). Exempt files are skipped entirely.
 */
export function repoDriftViolations(files: readonly RepoFile[]): RepoDriftViolation[] {
  const violations: RepoDriftViolation[] = [];

  for (const file of files) {
    if (EXEMPT_PATHS.has(file.path)) continue;
    const tokens = tokenize(file.content);
    let canonicalCount = 0;

    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].text !== ANCHOR) continue;

      // The span: anchor through the first `mcp`, within the caps above.
      const span: Token[] = [tokens[i]];
      for (let j = i + 1; j < tokens.length && j - i <= MAX_WINDOW; j++) {
        const token = tokens[j];
        if (token.line - tokens[i].line > MAX_LINE_GAP) break;
        span.push(token);
        if (token.text === END) break;
      }

      const reachedEnd = span[span.length - 1].text === END;
      const mentionsTarget = span.some((token) => token.text === TARGET);
      if (!reachedEnd || !mentionsTarget) continue; // prose or another tool's invocation

      const sequence = span.map((token) => token.text).filter((token) => !STRUCTURAL_TOKENS.has(token));
      if (isCanonicalSequence(sequence)) {
        canonicalCount++;
      } else {
        violations.push({
          kind: "drifted-command",
          file: file.path,
          line: span[0].line,
          actual: sequence.join(" "),
          message:
            `server command is "${sequence.join(" ")}", ` +
            `not the canonical "${CANONICAL_SERVER_COMMAND}"`,
        });
      }
    }

    if (canonicalCount === 0 && isPinnedPath(file.path)) {
      violations.push({
        kind: "missing-command",
        file: file.path,
        line: 0,
        message:
          `no copy of the canonical command "${CANONICAL_SERVER_COMMAND}" found — ` +
          "pinned files must carry it verbatim",
      });
    }
  }

  return violations;
}

/** Throw with the full violation list — the shape CI fails with. */
export function assertRepoAgreement(files: readonly RepoFile[]): void {
  const violations = repoDriftViolations(files);
  if (violations.length > 0) {
    throw new Error(
      `canonical-command repo drift (${violations.length}):\n` +
        violations.map((violation) => `  - [${violation.kind}] ${violation.file}:${violation.line} ${violation.message}`).join("\n"),
    );
  }
}
