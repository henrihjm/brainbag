// CLI entry for the doctor. Wires the pure layers together:
// parse args → build the Node environment → run checks → emit → exit code.
// Output discipline (spec D6): with --json, stdout carries exactly one JSON
// object and nothing else; all human output goes to stderr.

import "./checks.ts"; // side-effect: registers every audit-matrix row (spec D3)
import { parseDoctorArgs, usageText } from "./args.ts";
import { NodeEnvironment } from "./environment/node.ts";
import { buildJsonError, buildJsonReport, renderHumanReport, renderStderrSummary } from "./report.ts";
import { getChecks } from "./registry.ts";
import { exitCodeFor, runDoctor } from "./runner.ts";

function writeOut(text: string): void {
  process.stdout.write(`${text}\n`);
}

function writeErr(text: string): void {
  process.stderr.write(`${text}\n`);
}

function jsonOut(payload: unknown): void {
  writeOut(JSON.stringify(payload, null, 2));
}

/**
 * A startup failure (bad flags, unsupported platform, unknown check id) is the
 * doctor failing to run — exit 3, never a finding (spec D6).
 */
function emitStartupError(message: string, jsonRequested: boolean): 3 {
  if (jsonRequested) {
    jsonOut(buildJsonError(message));
  }
  writeErr(`doctor: ${message}`);
  if (!jsonRequested) {
    writeErr("(run with --json to get a JSON error object on stdout)");
  }
  return 3;
}

export async function main(argv: readonly string[]): Promise<number> {
  try {
    const parsed = parseDoctorArgs(argv);
    if (parsed.kind === "help") {
      writeOut(usageText());
      return 0;
    }
    if (parsed.kind === "error") {
      return emitStartupError(parsed.message, parsed.jsonRequested);
    }
    const options = parsed.options;

    const checks = getChecks();

    // --check ids naming nothing registered are user error, not a finding.
    if (options.checks !== undefined) {
      const known = new Set(checks.map((c) => c.id));
      const unknown = options.checks.filter((id) => !known.has(id));
      if (unknown.length > 0) {
        return emitStartupError(`unknown check id(s): ${unknown.join(", ")}`, options.json);
      }
    }

    let env: NodeEnvironment;
    try {
      env = new NodeEnvironment({ home: options.home });
    } catch (err) {
      // Unsupported platform — the doctor itself cannot run here.
      return emitStartupError(err instanceof Error ? err.message : String(err), options.json);
    }

    const outcome = await runDoctor(checks, options, env);

    if (outcome.crashed.length > 0) {
      // Doctor failure: exit 3 with the trace; other checks still ran and
      // their findings stay visible in the human report.
      if (options.json) {
        jsonOut(buildJsonError("one or more checks crashed during the run", outcome.crashed));
      }
      writeErr(renderStderrSummary(outcome));
      if (!options.json) {
        writeOut(renderHumanReport(outcome, metaFrom(env)));
      }
      for (const crash of outcome.crashed) {
        writeErr(`doctor: check ${crash.checkId} crashed: ${crash.message}`);
      }
      return 3;
    }

    if (options.json) {
      jsonOut(buildJsonReport(outcome, metaFrom(env)));
      writeErr(renderStderrSummary(outcome));
    } else {
      writeOut(renderHumanReport(outcome, metaFrom(env)));
    }
    return exitCodeFor(outcome);
  } catch (err) {
    // Unresolvable: the doctor itself crashed outside any check's isolation.
    const message = err instanceof Error ? err.stack ?? err.message : String(err);
    writeErr(`doctor: crashed — ${message}`);
    return 3;
  }
}

function metaFrom(env: NodeEnvironment) {
  return { platformOs: env.platform, home: env.home };
}
