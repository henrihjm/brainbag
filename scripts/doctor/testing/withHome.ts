// Fixture HOME builder (spec D4, "Fixtures & fake MCP server"): assembles a
// synthetic home — store tree, per-client configs in their documented formats,
// fake executables on a fake PATH — and an Environment bound to it. Every
// doctor test builds its world with this instead of touching the real machine.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  configContent,
  configPath,
  type ClientName,
  type ClientVariant,
} from "../clients.ts";
import type { Environment, Platform } from "../types.ts";
import { writeMcpServerUvx, type McpServerVariant } from "./mcp-server.ts";
import { createTestEnvironment, type TestEnvironmentOptions } from "./testEnvironment.ts";

/** A store note, verbatim — path relative to ~/basic-memory, content written byte-exact. */
export interface StoreNote {
  path: string;
  content: string;
}

/** Which named tools exist on the fixture PATH. Default: none — tests declare what they need. */
export type FakeTool = "uv" | "uvx" | "claude";

/**
 * How a fake tool behaves. "fake" = silent placeholder (which() finds it,
 * spawn succeeds quietly); an object scripts its output for checks that
 * read tool stdout (e.g. a fake `uv` whose `uv tool list` prints a
 * fixture list).
 */
export type FakeToolSpec = "fake" | { stdout?: string; exitCode?: number };

export interface WithHomeOptions {
  /** Reported platform; default "linux" (Claude Desktop only fixtures on darwin, per D7). */
  platform?: Platform;
  /** Store notes under <home>/basic-memory. `true` = the store dir exists but is empty. */
  store?: StoreNote[] | true;
  /** Per-client config states to lay down. Default: every client absent. */
  clients?: Partial<Record<ClientName, ClientVariant>>;
  /** Fake executables to place on the fake PATH. Default: none. */
  tools?: Partial<Record<FakeTool, FakeToolSpec>>;
  /**
   * When set, the fixture's `uvx` runs this scripted fake MCP server instead
   * of a placeholder (spec fixtures) — `uvx --prerelease=allow basic-memory
   * mcp` spawns the baked variant. Overrides a `tools.uvx` placeholder.
   */
  mcpServer?: McpServerVariant;
  /**
   * Dirs prepended to the fixture PATH (ahead of the fake bin), tilde-expanded
   * against the fixture home — PATH-membership fixtures (env.path).
   */
  pathDirs?: readonly string[];
  /** Fakes written into <home>/.local/bin — install.sh's landing zone. */
  localBinTools?: readonly FakeTool[];
  /** Scripted network/disk answers for the fixture Environment. */
  env?: Omit<TestEnvironmentOptions, "home" | "pathEnv" | "platform">;
}

export interface FixtureHome {
  /** Absolute fixture home; every fixture path derives from it. */
  home: string;
  /** The fake PATH directory (inside home) the fixture Environment searches. */
  fakeBin: string;
  /** The scripted fake MCP server laid down as `uvx`, when requested. */
  mcpServer: { path: string; variant: McpServerVariant } | null;
  /** Environment port bound to this fixture — the same object checks receive. */
  env: Environment;
  /** Remove the whole fixture tree. */
  dispose(): Promise<void>;
}

/** Directory (inside the fixture home) holding the fake executables. */
const FAKE_BIN = ".doctor-fake-bin";

/** Expand a leading "~/" against the fixture home (created inside withHome). */
function expandHome(dir: string, home: string): string {
  return dir.startsWith("~/") ? join(home, dir.slice(2)) : dir;
}

export async function withHome(options: WithHomeOptions = {}): Promise<FixtureHome> {
  const platform = options.platform ?? "linux";
  const home = await mkdtemp(join(tmpdir(), "doctor-home-"));
  const fakeBin = join(home, FAKE_BIN);
  const requestedServer = options.mcpServer === undefined ? null : { variant: options.mcpServer };
  /** Script path when the fake MCP server was requested; null otherwise. */
  let serverPath: string | null = null;

  try {
    if (options.store !== undefined) {
      await mkdir(join(home, "basic-memory"), { recursive: true });
      if (options.store !== true) {
        for (const note of options.store) {
          await mkdir(dirname(join(home, "basic-memory", note.path)), { recursive: true });
          await writeFile(join(home, "basic-memory", note.path), note.content, "utf8");
        }
      }
    }

    for (const [client, variant] of Object.entries(options.clients ?? {}) as [
      ClientName,
      ClientVariant,
    ][]) {
      const relative = configPath(client, platform);
      // null = no documented path on this platform (Claude Desktop on Linux):
      // the mirror of the doctor's skip-with-reason is a fixture with nothing to find.
      if (relative === null) continue;
      if (variant === "absent") continue; // nothing installed, nothing on disk
      const file = join(home, relative);
      // Client "installed": its config directory exists even when the file is missing.
      await mkdir(dirname(file), { recursive: true });
      if (variant === "no-config") continue; // installed, config file deliberately absent
      await writeFile(file, configContent(client, variant), "utf8");
    }

    for (const [tool, spec] of Object.entries(options.tools ?? {}) as [FakeTool, FakeToolSpec][]) {
      await writeFakeExecutable(fakeBin, tool, spec);
    }
    for (const tool of options.localBinTools ?? []) {
      await writeFakeExecutable(join(home, ".local/bin"), tool, "fake");
    }

    // The scripted fake server replaces any placeholder uvx — mcpServer wins
    // so handshake tests get the variant they asked for.
    if (requestedServer !== null) serverPath = await writeMcpServerUvx(fakeBin, requestedServer.variant);
  } catch (err) {
    // Never leak the half-built tree — the caller has no handle to dispose yet.
    await rm(home, { recursive: true, force: true });
    throw err;
  }

  const env = createTestEnvironment({
    home,
    pathEnv: [...(options.pathDirs ?? []).map((dir) => expandHome(dir, home)), fakeBin].join(":"),
    platform,
    ...options.env,
  });

  return {
    home,
    fakeBin,
    mcpServer: requestedServer === null || serverPath === null ? null : { path: serverPath, variant: requestedServer.variant },
    env,
    dispose: () => rm(home, { recursive: true, force: true }),
  };
}

async function writeFakeExecutable(dir: string, name: string, spec: FakeToolSpec): Promise<void> {
  await mkdir(dir, { recursive: true });
  // "fake": minimal placeholder — findable via which(), spawnable, decides
  // nothing. Scripted: prints the given stdout (heredoc, no shell
  // interpolation) and exits with the given code, so checks reading tool
  // output get deterministic bytes.
  const body =
    spec === "fake"
      ? `#!/bin/sh\n# fake ${name} for doctor fixtures\nexit 0\n`
      : `#!/bin/sh\n# fake ${name} for doctor fixtures (scripted)\ncat <<'DOCTOR_FIXTURE_EOF'\n${spec.stdout ?? ""}\nDOCTOR_FIXTURE_EOF\nexit ${spec.exitCode ?? 0}\n`;
  await writeFile(join(dir, name), body, { mode: 0o755 });
}
