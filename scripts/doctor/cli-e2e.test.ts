// CLI end-to-end (spec deliverable "CLI end-to-end"; D4/D6): the REAL
// entrypoint — `node bin.mjs` with its tsx registration chain, the REAL
// 38-check registry, and the REAL NodeEnvironment — over synthetic fixture
// HOMEs. Six scenarios from the spec's "states a run can land in" table:
// healthy, error findings, warnings-only, offline, missing store, doctor
// crash — asserting exit codes 0/1/2/3 and jq-clean stdout (exactly one JSON
// object), plus the --fix loop end to end with its re-verify pass.
//
// D4 discipline: no network (offline is simulated by a fetch preload that
// fails like an unresolving DNS; every other scenario passes --no-network or
// touches no network path), no real uv/clients/store — the child's PATH
// contains only the fixture fake bin, node, and system dirs.

import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { withHome, type FixtureHome, type StoreNote } from "./testing/withHome.ts";

const execFileAsync = promisify(execFile);

const BIN_DIR = dirname(fileURLToPath(import.meta.url));
const SPAWN_TIMEOUT_MS = 90_000;

interface E2eJsonReport {
  generatedAt: string;
  platform: { os: string; home: string };
  summary: { error: number; warn: number; info: number; skipped: number };
  findings: Array<{
    checkId: string;
    severity: string;
    title: string;
    explanation: string;
    evidence: Record<string, unknown>;
    fix: { kind: string; description: string; command?: string[]; restartHint?: string };
  }>;
  skipped: Array<{ checkId: string; reason: string }>;
  fixesApplied: Array<{ checkId: string; action: string; detail: string }>;
  fixesRemaining?: Array<{ checkId: string; detail: string }>;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Spawn the real entrypoint. Non-zero exits reject execFileAsync — the code
 * rides on the error object; anything without a numeric exit code (a hang
 * killed by the spawn timeout, a spawn crash) rethrows: that is a failed e2e.
 */
async function runDoctor(args: readonly string[], env: Record<string, string>): Promise<RunResult> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, ["bin.mjs", ...args], {
      cwd: BIN_DIR,
      env,
      timeout: SPAWN_TIMEOUT_MS,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const failure = err as { code?: unknown; stdout?: string; stderr?: string };
    if (typeof failure.code !== "number") throw err;
    return { code: failure.code, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" };
  }
}

/** Child env for a fixture run: PATH = fake bin (fixture fakes win), node (the fake server's `env node` shebang), system dirs (fix commands like mkdir). */
function fixtureChildEnv(fixture: FixtureHome, overrides: Record<string, string> = {}): Record<string, string> {
  const path = [fixture.fakeBin, dirname(process.execPath), "/bin", "/usr/bin"].join(":");
  return { ...process.env, PATH: path, HOME: fixture.home, NODE_OPTIONS: "", ...overrides };
}

const UV_TOOL_LIST = "basic-memory v0.23.2\n- basic-memory\n";

const GOOD_NOTES: StoreNote[] = [
  { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\n---\n\nSee [[Beta]].\n" },
  { path: "beta.md", content: "---\ntitle: Beta\npermalink: beta\n---\n\nBack to [[alpha]].\n" },
];

const HEALTHY_CLIENTS = {
  "claude-code": "canonical",
  cursor: "canonical",
  codex: "canonical",
  vscode: "canonical",
} as const;

/** The fully healthy machine: every auditable client canonical, uv + basic-memory fake, handshake-capable server. */
async function healthyHome(store: StoreNote[] | true = GOOD_NOTES): Promise<FixtureHome> {
  return withHome({
    store,
    clients: HEALTHY_CLIENTS,
    tools: { uv: { stdout: UV_TOOL_LIST } },
    mcpServer: "success",
  });
}

function jsonReportOf(result: RunResult): E2eJsonReport {
  // jq-clean discipline (D6): the whole stdout must BE one JSON object —
  // JSON.parse rejects any extra output, so this is the parseability assert.
  return JSON.parse(result.stdout) as E2eJsonReport;
}

describe("cli e2e — the real entrypoint over fixture homes", () => {
  it(
    "healthy: exit 0, zero findings, skipped rows carry reasons, stdout is one JSON object",
    async () => {
      const fixture = await healthyHome();
      try {
        const result = await runDoctor(
          ["--json", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(result.code).toBe(0);
        const report = jsonReportOf(result);
        expect(report.summary).toEqual({ error: 0, warn: 0, info: 0, skipped: 9 });
        expect(report.findings).toEqual([]);
        expect(report.fixesApplied).toEqual([]);
        expect(report.platform.home).toBe(fixture.home);
        expect(["linux", "darwin"]).toContain(report.platform.os);
        // Documented top-level keys only — no fixesRemaining on a read-only run.
        expect(Object.keys(report).sort()).toEqual([
          "findings",
          "fixesApplied",
          "generatedAt",
          "platform",
          "skipped",
          "summary",
        ]);
        const skippedIds = report.skipped.map((row) => row.checkId);
        // The skipped state is first-class: every skip names its reason.
        for (const row of report.skipped) expect(row.reason.length).toBeGreaterThan(0);
        expect(skippedIds.filter((id) => id.startsWith("mcp.claude-desktop."))).toHaveLength(5);
        expect(skippedIds).toContain("store.index");
        expect(skippedIds).toContain("env.version");
        expect(skippedIds).toContain("mcp.chatgpt.endpoint");
        expect(skippedIds).toContain("sys.network");
        // Under --json the human report stays on stderr as a one-liner.
        expect(result.stderr).toContain("doctor: 0 error · 0 warn · 0 info · 9 skipped");
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "error findings: exit 1, errors before warns before infos in the JSON findings array",
    async () => {
      // uv missing (env.uv error) + a Cursor config with a JSON syntax error
      // (config-parse error) + three uninstalled clients (info rows).
      const fixture = await withHome({
        store: true,
        clients: { cursor: "unparseable" },
      });
      try {
        const result = await runDoctor(
          ["--json", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(result.code).toBe(1);
        const report = jsonReportOf(result);
        expect(report.summary.error).toBe(2);
        expect(report.summary.info).toBe(3);
        // Errors first (checkId tiebreak), then the infos — the spec's order.
        expect(report.findings.map((f) => f.checkId)).toEqual([
          "env.uv",
          "mcp.cursor.config-parse",
          "mcp.claude-code.installed",
          "mcp.codex.installed",
          "mcp.vscode.installed",
        ]);
        const envUv = report.findings[0];
        expect(envUv?.severity).toBe("error");
        expect(envUv?.explanation.length).toBeGreaterThan(0);
        expect(envUv?.evidence.uv).toBeNull();
        expect(envUv?.fix.kind).toBe("auto");
        expect(envUv?.fix.command).toEqual([
          "sh",
          "-c",
          "curl -LsSf https://astral.sh/uv/install.sh | sh",
        ]);
        const configParse = report.findings[1];
        expect(configParse?.fix.kind).toBe("manual");
        expect(configParse?.evidence.path).toContain(".cursor/mcp.json");
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "warnings-only: exit 2, human report on stdout with explanation, evidence, and repair",
    async () => {
      // A front-matter-less, linkless note among healthy notes: one warn
      // (front matter) + one info (graph-isolated) — nothing error-severity.
      const fixture = await healthyHome([
        ...GOOD_NOTES,
        { path: "loose.md", content: "Just some prose. No front matter, no links.\n" },
      ]);
      try {
        const result = await runDoctor(
          ["--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(result.code).toBe(2);
        // Human mode: the report goes to stdout, stderr stays silent.
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("doctor — brainbag environment audit");
        expect(result.stdout).toContain("▲ WARN store.frontmatter");
        expect(result.stdout).toContain("· INFO store.orphans");
        expect(result.stdout).toContain("why:");
        expect(result.stdout).toContain("evidence:");
        expect(result.stdout).toContain("auto-fix:"); // front-matter prepend is matrix-auto
        expect(result.stdout).toContain("no repair available"); // the orphan row says so explicitly
        expect(result.stdout).not.toContain("no findings"); // this is not a healthy run
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "offline: fail-soft — PyPI probe warns, network checks skip with reasons, exit still 2",
    async () => {
      const fixture = await healthyHome();
      try {
        // Simulate an offline machine for the REAL entrypoint: a preload that
        // makes every fetch reject like an unresolvable name (D4: no network).
        const preload = join(fixture.home, ".doctor-offline.cjs");
        await writeFile(
          preload,
          [
            "// e2e offline simulation: every fetch fails at name resolution",
            "globalThis.fetch = () => {",
            "  const error = new Error('preloaded offline: name resolution failed');",
            "  error.code = 'ENOTFOUND';",
            "  return Promise.reject(error);",
            "};",
            "",
          ].join("\n"),
          "utf8",
        );
        const result = await runDoctor(
          ["--json", `--home=${fixture.home}`],
          fixtureChildEnv(fixture, { NODE_OPTIONS: `--require ${preload}` }),
        );
        expect(result.code).toBe(2);
        const report = jsonReportOf(result);
        // Offline deltas vs the healthy run: sys.network flips from skipped
        // to a fail-soft warn finding (8 skips, not 9).
        expect(report.summary).toEqual({ error: 0, warn: 1, info: 0, skipped: 8 });
        const network = report.findings[0];
        expect(network?.checkId).toBe("sys.network");
        expect(network?.severity).toBe("warn"); // fail-soft, never an error (D5)
        expect(network?.evidence.result).toBe("offline");
        const skippedIds = report.skipped.map((row) => row.checkId);
        expect(skippedIds).toContain("env.version"); // PyPI unreachable → skip, not fail
        const versionSkip = report.skipped.find((row) => row.checkId === "env.version");
        expect(versionSkip?.reason).toContain("PyPI is unreachable");
        expect(skippedIds).toContain("mcp.chatgpt.endpoint");
        const chatgptSkip = report.skipped.find((row) => row.checkId === "mcp.chatgpt.endpoint");
        expect(chatgptSkip?.reason).toContain("could not reach the network at all");
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "missing store: one error finding, the other store checks skip with reasons, exit 1",
    async () => {
      const fixture = await withHome({ tools: { uv: { stdout: UV_TOOL_LIST } } });
      try {
        const result = await runDoctor(
          ["--json", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(result.code).toBe(1);
        const report = jsonReportOf(result);
        const present = report.findings.find((f) => f.checkId === "store.present");
        expect(present?.severity).toBe("error");
        expect(present?.fix.kind).toBe("auto");
        expect(present?.fix.description).toContain("install.sh");
        const storeSkips = report.skipped
          .filter((row) => row.checkId.startsWith("store.") && row.checkId !== "store.present")
          .map((row) => row.checkId);
        expect(storeSkips).toEqual([
          "store.frontmatter",
          "store.links",
          "store.schema",
          "store.orphans",
          "store.index",
        ]);
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "doctor crash: bad flag exits 3 with a JSON error object; unknown check id fails loudly in human mode",
    async () => {
      const fixture = await healthyHome();
      try {
        const jsonFailure = await runDoctor(
          ["--json", "--bogus", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(jsonFailure.code).toBe(3);
        // The startup-error object is its own documented shape, not the report:
        // { error: { message, hint? } } — parse the whole stdout (jq-clean).
        const payload = JSON.parse(jsonFailure.stdout) as { error: { message: string } };
        expect(payload.error.message).toMatch(/unknown flag/);

        const humanFailure = await runDoctor(
          ["--check=nope", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(humanFailure.code).toBe(3);
        expect(humanFailure.stdout).toBe("");
        expect(humanFailure.stderr).toMatch(/unknown check id/);
      } finally {
        await fixture.dispose();
      }
    },
    120_000,
  );

  it(
    "fix loop: --fix repairs the missing store, re-verify runs clean, exit 0; a second --fix is a no-op",
    async () => {
      // The healthy machine minus the store: withHome is called WITHOUT a
      // store key (the dir must not exist — the fix's job is to create it).
      const fixture = await withHome({
        clients: HEALTHY_CLIENTS,
        tools: { uv: { stdout: UV_TOOL_LIST } },
        mcpServer: "success",
      });
      try {
        const first = await runDoctor(
          ["--fix", "--json", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(first.code).toBe(0);
        const firstReport = jsonReportOf(first);
        // The report reflects the world AFTER the fixes: clean findings, the
        // repair receipt on fixesApplied, the announce on stderr.
        expect(firstReport.findings).toEqual([]);
        expect(firstReport.summary.error).toBe(0);
        expect(firstReport.fixesApplied).toHaveLength(1);
        expect(firstReport.fixesApplied[0]?.checkId).toBe("store.present");
        expect(firstReport.fixesApplied[0]?.action).toBe(
          `ran: mkdir -p ${fixture.home}/basic-memory`,
        );
        expect(first.stderr).toContain("fix store.present:");
        expect(first.stderr).toContain("→ applied");
        // The fix actually happened on disk (created the directory, seeded nothing).
        const storeStat = await fixture.env.stat(`${fixture.home}/basic-memory`);
        expect(storeStat.exists).toBe(true);
        expect((await fixture.env.listFiles(`${fixture.home}/basic-memory`, "*.md")).length).toBe(0);

        // Idempotence through the real binary: a second --fix run finds the
        // world already repaired — no candidates, no writes, still exit 0.
        const second = await runDoctor(
          ["--fix", "--json", "--no-network", `--home=${fixture.home}`],
          fixtureChildEnv(fixture),
        );
        expect(second.code).toBe(0);
        const secondReport = jsonReportOf(second);
        expect(secondReport.fixesApplied).toEqual([]);
        expect(secondReport.findings).toEqual([]);
        expect(second.stderr).not.toContain("fix store.present:");
      } finally {
        await fixture.dispose();
      }
    },
    180_000,
  );
});
