// @vitest-environment node
//
// withHome round-trips: what the builder lays down is exactly what the
// fixture Environment sees back — store trees, client configs in their
// documented formats, fake executables isolated from the real machine (spec D4).

import { access } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalEntry, configPath, serversKey } from "../clients.ts";
import { withHome, type WithHomeOptions } from "./withHome.ts";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Build, run assertions, always dispose — fixtures never outlive their test. */
async function withFixture(
  options: WithHomeOptions,
  run: (fx: Awaited<ReturnType<typeof withHome>>) => Promise<void>,
): Promise<void> {
  const fx = await withHome(options);
  try {
    await run(fx);
  } finally {
    await fx.dispose();
  }
}

/** Read the client config the builder wrote and return it parsed as JSON. */
async function readJson(
  fx: { home: string; env: Awaited<ReturnType<typeof withHome>>["env"] },
  client: Parameters<typeof configPath>[0],
  platform: Parameters<typeof configPath>[1],
): Promise<unknown> {
  const relative = configPath(client, platform);
  if (relative === null) throw new Error(`${client} has no config path on this platform`);
  const raw = await fx.env.readFile(join(fx.home, relative));
  if (raw === null) throw new Error(`${client} config missing at ${relative}`);
  return JSON.parse(raw) as unknown;
}

/** Walk a parsed config down the servers key path to the servers object. */
function serversAt(root: unknown, client: Parameters<typeof serversKey>[0]): Record<string, unknown> {
  let node = root as Record<string, unknown>;
  for (const key of serversKey(client)) {
    node = node[key] as Record<string, unknown>;
  }
  return node;
}

describe("withHome — basics", () => {
  it("creates a unique fixture home the Environment is bound to, and disposes it", async () => {
    const first = await withHome({});
    const second = await withHome({});
    try {
      expect(first.home).not.toBe(second.home);
      expect(first.env.home).toBe(first.home);
      expect(first.env.platform).toBe("linux"); // default
      expect(await exists(first.home)).toBe(true);
      await first.dispose();
      expect(await exists(first.home)).toBe(false);
    } finally {
      await second.dispose();
    }
  });

  it("reports an overridden platform", async () => {
    await withFixture({ platform: "darwin" }, async (fx) => {
      expect(fx.env.platform).toBe("darwin");
    });
  });

  it("binds env writes inside the fixture and round-trips content", async () => {
    await withFixture({}, async (fx) => {
      const file = join(fx.home, "scratch.txt");
      await fx.env.writeFile(file, "written through the port");
      expect(await fx.env.readFile(file)).toBe("written through the port");
      expect(await fx.env.stat(file)).toMatchObject({ exists: true, readable: true, size: 24 });
    });
  });
});

describe("withHome — store trees", () => {
  it("creates an empty store directory for store: true", async () => {
    await withFixture({ store: true }, async (fx) => {
      expect(await fx.env.stat(join(fx.home, "basic-memory"))).toMatchObject({ exists: true, readable: true });
      expect(await fx.env.listFiles(join(fx.home, "basic-memory"), "*.md")).toEqual([]);
    });
  });

  it("writes notes verbatim and lists them recursively through the port", async () => {
    const note = "---\ntitle: Alpha\npermalink: alpha\n---\n\nBody text.\n";
    await withFixture(
      {
        store: [
          { path: "alpha.md", content: note },
          { path: "projects/sub/nested.md", content: "# nested\n" },
        ],
      },
      async (fx) => {
        const storeDir = join(fx.home, "basic-memory");
        expect(await fx.env.readFile(join(storeDir, "alpha.md"))).toBe(note);
        expect(await fx.env.listFiles(storeDir, "*.md")).toEqual([
          join(storeDir, "alpha.md"),
          join(storeDir, "projects/sub/nested.md"),
        ]);
      },
    );
  });

  it("leaves the store absent when store is not requested", async () => {
    await withFixture({}, async (fx) => {
      expect((await fx.env.stat(join(fx.home, "basic-memory"))).exists).toBe(false);
    });
  });
});

describe("withHome — client configs (JSON)", () => {
  it("canonical cursor config carries the exact canonical entry", async () => {
    await withFixture({ clients: { cursor: "canonical" } }, async (fx) => {
      const servers = serversAt(await readJson(fx, "cursor", "linux"), "cursor");
      expect(servers["basic-memory"]).toEqual(canonicalEntry());
      // canonical is template-exact: no neighbor entries to clean up around
      expect(Object.keys(servers)).toEqual(["basic-memory"]);
    });
  });

  it("drifted cursor config keeps a neighbor and loses only the prerelease flag", async () => {
    await withFixture({ clients: { cursor: "drifted" } }, async (fx) => {
      const servers = serversAt(await readJson(fx, "cursor", "linux"), "cursor");
      expect(servers["basic-memory"]).toEqual({ command: "uvx", args: ["basic-memory", "mcp"] });
      expect(servers["other-server"]).toEqual({ command: "other-tool", args: ["--neighbor"] });
    });
  });

  it("no-server cursor config parses but has no basic-memory entry", async () => {
    await withFixture({ clients: { cursor: "no-server" } }, async (fx) => {
      const servers = serversAt(await readJson(fx, "cursor", "linux"), "cursor");
      expect(servers["basic-memory"]).toBeUndefined();
      expect(servers["other-server"]).toBeDefined();
    });
  });

  it("unparseable cursor config is not valid JSON", async () => {
    await withFixture({ clients: { cursor: "unparseable" } }, async (fx) => {
      const raw = await fx.env.readFile(join(fx.home, configPath("cursor", "linux") as string));
      expect(() => JSON.parse(raw as string)).toThrow();
    });
  });

  it("no-config cursor keeps the client dir but no file", async () => {
    await withFixture({ clients: { cursor: "no-config" } }, async (fx) => {
      expect(await exists(join(fx.home, ".cursor"))).toBe(true);
      expect(await exists(join(fx.home, ".cursor", "mcp.json"))).toBe(false);
    });
  });

  it("absent cursor leaves nothing on disk", async () => {
    await withFixture({ clients: { cursor: "absent" } }, async (fx) => {
      expect(await exists(join(fx.home, ".cursor"))).toBe(false);
    });
  });

  it("vscode nests under mcp → servers, claude-code at ~/.claude.json", async () => {
    await withFixture({ clients: { vscode: "canonical", "claude-code": "canonical" } }, async (fx) => {
      expect(serversAt(await readJson(fx, "vscode", "linux"), "vscode")["basic-memory"]).toEqual(canonicalEntry());
      const claudeCode = await readJson(fx, "claude-code", "linux");
      expect((claudeCode as Record<string, unknown>)["mcpServers"]).toBeDefined();
    });
  });

  it("claude-desktop fixtures on darwin only", async () => {
    await withFixture({ platform: "darwin", clients: { "claude-desktop": "canonical" } }, async (fx) => {
      const servers = serversAt(await readJson(fx, "claude-desktop", "darwin"), "claude-desktop");
      expect(servers["basic-memory"]).toEqual(canonicalEntry());
      // darwin path resolves under the fixture home (readJson above found the file there)
      expect(await exists(join(fx.home, "Library/Application Support/Claude"))).toBe(true);
    });
    await withFixture({ clients: { "claude-desktop": "canonical" } }, async (fx) => {
      // linux: no documented path (D7) — the builder lays down nothing at all
      expect(await exists(join(fx.home, "Library"))).toBe(false);
    });
  });
});

describe("withHome — client configs (TOML)", () => {
  it("canonical codex config holds the canonical TOML table", async () => {
    await withFixture({ clients: { codex: "canonical" } }, async (fx) => {
      const raw = await fx.env.readFile(join(fx.home, ".codex", "config.toml"));
      expect(raw).toContain("[mcp_servers.basic-memory]");
      expect(raw).toContain('command = "uvx"');
      expect(raw).toContain('args = ["--prerelease=allow", "basic-memory", "mcp"]');
    });
  });

  it("drifted codex config keeps its neighbor table and drops the flag from basic-memory only", async () => {
    await withFixture({ clients: { codex: "drifted" } }, async (fx) => {
      const raw = await fx.env.readFile(join(fx.home, ".codex", "config.toml"));
      expect(raw).toContain("[other]");
      expect(raw).toContain('setting = "value"');
      expect(raw).toContain("[mcp_servers.basic-memory]");
      expect(raw).not.toContain("--prerelease=allow");
    });
  });

  it("unparseable codex config has an unclosed table header", async () => {
    await withFixture({ clients: { codex: "unparseable" } }, async (fx) => {
      const raw = await fx.env.readFile(join(fx.home, ".codex", "config.toml"));
      expect(raw).toContain("[mcp_servers.basic-memory\n");
    });
  });
});

describe("withHome — fake tools and PATH isolation", () => {
  it("requested fakes resolve on the fixture PATH, everything else stays invisible", async () => {
    await withFixture({ tools: { uv: "fake", uvx: "fake", claude: "fake" } }, async (fx) => {
      expect(await fx.env.which("uv")).toBe(join(fx.fakeBin, "uv"));
      expect(await fx.env.which("uvx")).toBe(join(fx.fakeBin, "uvx"));
      expect(await fx.env.which("claude")).toBe(join(fx.fakeBin, "claude"));
      // Real tools on this machine's PATH must not leak through
      expect(await fx.env.which("sh")).toBeNull();
      expect(await fx.env.which("node")).toBeNull();
    });
  });

  it("default fixture has no tools at all", async () => {
    await withFixture({}, async (fx) => {
      expect(await fx.env.which("uv")).toBeNull();
      expect(await fx.env.which("uvx")).toBeNull();
      expect(await fx.env.which("claude")).toBeNull();
    });
  });

  it("resolves a full-path command directly without consulting the fake PATH", async () => {
    await withFixture({}, async (fx) => {
      // Separator = location, not lookup (port contract) — works for /bin/sh
      // on macOS and Linux alike.
      expect(await fx.env.which("/bin/sh")).toBe("/bin/sh");
    });
  });

  it("spawning a missing tool reports spawnError instead of throwing", async () => {
    await withFixture({}, async (fx) => {
      const result = await fx.env.spawn(["uvx", "--version"]);
      expect(result.spawnError).toBe("command not found: uvx");
      expect(result.timedOut).toBe(false);
    });
  });
});

describe("withHome — scripted network/disk answers", () => {
  it("defaults the fixture offline and disk-unknown", async () => {
    await withFixture({}, async (fx) => {
      expect(await fx.env.probeHttp("https://example.invalid", 100)).toBe("unreachable");
      expect(await fx.env.pypiLatest("basic-memory")).toBeNull();
      expect(await fx.env.diskFree(fx.home)).toBeNull();
    });
  });

  it("scripts overrides without touching any network", async () => {
    await withFixture({ env: { probeHttp: "ok", pypiLatest: "9.9.9", diskFree: 42 } }, async (fx) => {
      expect(await fx.env.probeHttp("https://example.invalid", 100)).toBe("ok");
      expect(await fx.env.pypiLatest("basic-memory")).toBe("9.9.9");
      expect(await fx.env.diskFree(fx.home)).toBe(42);
    });
  });
});
