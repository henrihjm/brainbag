// Shared `uv tool list` access for the env checks that need to know what is
// installed (env.basic-memory, env.version). One reader, one parser — the
// checks stay pure consumers of the Environment port.

import type { CheckContext } from "../types.ts";

export interface UvToolEntry {
  /** First token of a tool-list line, e.g. "basic-memory". */
  name: string;
  /** Version token with any leading "v" stripped; null when the line carries none. */
  version: string | null;
}

/**
 * Parse `uv tool list` output. uv prints one tool per line ("basic-memory
 * v0.23.2") followed by indented executable lines ("- basic-memory"); only
 * the tool lines matter here, so indented continuation lines are dropped.
 */
export function parseUvToolList(stdout: string): UvToolEntry[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("-"))
    .map((line) => {
      const tokens = line.split(/\s+/);
      const name = tokens[0] ?? "";
      const versionToken = tokens.slice(1).find((token) => /^v?\d/.test(token));
      return {
        name,
        version: versionToken === undefined ? null : versionToken.replace(/^v/, ""),
      };
    })
    .filter((entry) => entry.name.length > 0);
}

export type UvToolListOutcome =
  | { ok: true; entries: UvToolEntry[]; uvPath: string }
  | { ok: false; skipReason: string };

/**
 * Run `uv tool list` through the port and parse it. Every failure mode
 * (uv absent, spawn error, timeout, non-zero exit) degrades to a
 * skipped-with-reason outcome — never a finding, never a throw: the check
 * that owns the underlying problem (env.uv) reports it.
 */
export async function readUvTools(ctx: CheckContext): Promise<UvToolListOutcome> {
  const uvPath = await ctx.env.which("uv");
  if (uvPath === null) {
    return { ok: false, skipReason: "uv is not installed — the env.uv check carries that finding" };
  }
  const result = await ctx.env.spawn(["uv", "tool", "list"], { timeoutMs: ctx.options.timeoutMs });
  if (result.timedOut) {
    return { ok: false, skipReason: "`uv tool list` timed out — uv may be wedged" };
  }
  if (result.spawnError !== null) {
    return { ok: false, skipReason: `could not run \`uv tool list\`: ${result.spawnError}` };
  }
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 120);
    return {
      ok: false,
      skipReason: `\`uv tool list\` exited ${String(result.code)}${detail.length > 0 ? `: ${detail}` : ""}`,
    };
  }
  return { ok: true, entries: parseUvToolList(result.stdout), uvPath };
}
