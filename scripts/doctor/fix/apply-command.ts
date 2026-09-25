// Command FixPlan application (spec D2: "environment fixes shell out to
// install.sh-equivalent idempotent commands"). Every spawn goes through the
// Environment port with the doctor's timeout — a wedged installer is killed
// and reported, never hung on (spec D5).

import type { Environment } from "../types.ts";
import { FixFailure } from "./types.ts";

export interface CommandOutcome {
  /** Human action line, e.g. `ran: uv tool install basic-memory --prerelease=allow`. */
  action: string;
}

/**
 * Run one command plan to completion. Non-zero exit, spawn failure, and
 * timeout all become FixFailures carrying the command's own diagnostic
 * output — the fix pass routes them to "remaining", never swallows them.
 */
export async function applyCommand(
  command: readonly string[],
  env: Environment,
  timeoutMs: number,
): Promise<CommandOutcome> {
  if (command.length === 0) {
    throw new FixFailure("command plan is empty");
  }
  const result = await env.spawn([...command], { timeoutMs });
  const printable = command.join(" ");
  if (result.timedOut) {
    throw new FixFailure(`"${printable}" timed out after ${timeoutMs}ms and was killed`);
  }
  if (result.spawnError !== null) {
    throw new FixFailure(`"${printable}" could not run: ${result.spawnError}`);
  }
  if (result.code !== 0) {
    const outputTail = tail(
      [result.stderr.trim(), result.stdout.trim()].filter((text) => text.length > 0).join(" | "),
    );
    throw new FixFailure(
      `"${printable}" exited ${result.code ?? "with a signal"}${outputTail.length > 0 ? `: ${outputTail}` : ""}`,
    );
  }
  return { action: `ran: ${printable}` };
}

/** Last ~200 chars of combined output — enough to diagnose, not a log dump. */
function tail(text: string): string {
  return text.length <= 200 ? text : `…${text.slice(-200)}`;
}
