// Pure argv parser for the doctor CLI. Errors are values, not throws — the CLI
// maps them to exit code 3 (the doctor itself failed to run, spec D6).

import type { CheckCategory, DoctorOptions } from "./types.ts";

export const DEFAULT_TIMEOUT_MS = 10_000;

export const CATEGORIES = ["mcp", "store", "env", "sys"] as const satisfies readonly CheckCategory[];

export type ParsedArgs =
  | { kind: "ok"; options: DoctorOptions }
  | { kind: "help" }
  | { kind: "error"; message: string; jsonRequested: boolean };

const VALUE_FLAGS: ReadonlySet<string> = new Set(["--category", "--check", "--home", "--timeout"]);

const BOOLEAN_FLAGS: ReadonlySet<string> = new Set(["--fix", "--json", "--no-network", "--help"]);

export function usageText(): string {
  return [
    "doctor — audit the brainbag knowledge layer environment",
    "",
    "Usage: doctor [options]",
    "",
    "Options:",
    "  --fix               apply the repairs the audit matrix marks auto (default: read-only)",
    "  --json              emit one JSON object on stdout; human output moves to stderr",
    "  --category=<list>   comma-separated subset: mcp,store,env,sys",
    "  --check=<id>        run only these checks (repeatable)",
    "  --home=<path>       override $HOME for all store/config paths",
    "  --timeout=<ms>      MCP handshake / spawn timeout in ms (default 10000)",
    "  --no-network        skip network-dependent checks",
    "  --help              show this help",
    "",
    "Exit codes: 0 healthy · 1 any error-severity finding · 2 warn/info only ·",
    "3 the doctor itself failed to run (bad flags, crashed check)",
  ].join("\n");
}

export function parseDoctorArgs(argv: readonly string[]): ParsedArgs {
  // Help short-circuits from any position — before flag validation — so
  // `doctor --help` (or `doctor --json --help …`) always answers with usage.
  if (argv.includes("--help")) return { kind: "help" };

  // D6 discipline: whenever the run asked for --json, a startup error emits
  // the JSON error object — regardless of where the offending flag sits
  // relative to --json on the command line. Scripting consumers must never
  // need heuristics to parse the doctor's output.
  const jsonRequested = argv.includes("--json");

  const options: DoctorOptions = {
    fix: false,
    json: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    noNetwork: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      return { kind: "error", message: `unexpected argument: ${arg}`, jsonRequested };
    }

    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);

    if (BOOLEAN_FLAGS.has(flag)) {
      if (inlineValue !== undefined) {
        return {
          kind: "error",
          message: `flag ${flag} does not take a value`,
          jsonRequested,
        };
      }
      if (flag === "--fix") options.fix = true;
      if (flag === "--json") options.json = true;
      if (flag === "--no-network") options.noNetwork = true;
      continue;
    }

    if (VALUE_FLAGS.has(flag)) {
      let value = inlineValue;
      if (value === undefined) {
        if (i + 1 >= argv.length) {
          return {
            kind: "error",
            message: `flag ${flag} requires a value`,
            jsonRequested,
          };
        }
        i += 1;
        value = argv[i];
      }
      const problem = applyValueFlag(flag, value, options);
      if (problem !== null) {
        return { kind: "error", message: problem, jsonRequested };
      }
      continue;
    }

    return { kind: "error", message: `unknown flag: ${flag}`, jsonRequested };
  }

  return { kind: "ok", options };
}

/** Apply a value flag to options; returns an error message, or null when valid. */
function applyValueFlag(
  flag: string,
  value: string,
  options: DoctorOptions,
): string | null {
  switch (flag) {
    case "--category": {
      const parts = value.split(",").map((part) => part.trim());
      if (parts.some((part) => part.length === 0)) {
        return `flag --category got an empty value ("${value}")`;
      }
      const unknown = parts.filter((part) => !CATEGORIES.includes(part as CheckCategory));
      if (unknown.length > 0) {
        return `unknown category: ${unknown.join(", ")} (valid: ${CATEGORIES.join(", ")})`;
      }
      options.categories = [...new Set(parts)] as CheckCategory[];
      return null;
    }
    case "--check": {
      if (value.length === 0) return "flag --check requires a non-empty check id";
      (options.checks ??= []).push(value);
      return null;
    }
    case "--home": {
      if (value.length === 0) return "flag --home requires a non-empty path";
      options.home = value;
      return null;
    }
    case "--timeout": {
      const ms = Number(value);
      if (value.length === 0 || !Number.isInteger(ms) || ms <= 0) {
        return "flag --timeout expects a positive integer number of milliseconds";
      }
      options.timeoutMs = ms;
      return null;
    }
    default:
      return `unknown flag: ${flag}`;
  }
}
