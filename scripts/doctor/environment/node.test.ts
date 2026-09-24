// @vitest-environment node
//
// Node-adapter tests against fixture HOME trees and loopback fakes — no real
// uv/clients/store, no external network (spec D4). The only network touched
// is 127.0.0.1 servers this file spins up itself.

import * as fsPromises from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  NodeEnvironment,
  classifyProbeFailure,
  globToRegExp,
  resolvePlatform,
} from "./node.ts";

let fixtureHome = "";

async function makeFixtureHome(): Promise<string> {
  const home = await fsPromises.mkdtemp(join(tmpdir(), "doctor-env-"));
  fixtureHome = home;
  return home;
}

afterEach(async () => {
  if (fixtureHome !== "") {
    await fsPromises.rm(fixtureHome, { recursive: true, force: true });
    fixtureHome = "";
  }
});

/** Loopback HTTP server bound to an ephemeral port; never touches a real network. */
async function listen(
  handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void,
): Promise<Server> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function url(server: Server, path = "/"): string {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}${path}`;
}

async function writeExecutable(dir: string, name: string, body: string): Promise<string> {
  await fsPromises.mkdir(dir, { recursive: true });
  const file = join(dir, name);
  await fsPromises.writeFile(file, body, { mode: 0o755 });
  return file;
}

describe("resolvePlatform", () => {
  it("accepts darwin and linux", () => {
    expect(resolvePlatform("darwin")).toBe("darwin");
    expect(resolvePlatform("linux")).toBe("linux");
  });

  it("rejects unsupported platforms (Windows is out of scope, spec D7)", () => {
    expect(() => resolvePlatform("win32")).toThrow(/macOS and Linux only/);
  });
});

describe("globToRegExp", () => {
  it("matches within a single path segment", () => {
    const re = globToRegExp("*.md");
    expect(re.test("note.md")).toBe(true);
    expect(re.test("my-note.md")).toBe(true);
    expect(re.test("note.txt")).toBe(false);
    expect(re.test("note.md.bak")).toBe(false);
  });

  it("escapes regex specials in the pattern", () => {
    expect(globToRegExp("a.b").test("a.b")).toBe(true);
    expect(globToRegExp("a.b").test("axb")).toBe(false);
  });
});

describe("NodeEnvironment file operations", () => {
  it("readFile returns content for an existing file", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const file = join(home, "note.md");
    await fsPromises.writeFile(file, "hello", "utf8");
    await expect(env.readFile(file)).resolves.toBe("hello");
  });

  it("readFile returns null on ENOENT, never throws", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    await expect(env.readFile(join(home, "missing.md"))).resolves.toBeNull();
    // A missing parent directory component is also a null, not a throw.
    await expect(env.readFile(join(home, "no", "such", "file.md"))).resolves.toBeNull();
  });

  it("writeFile then readFile round-trips", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const file = join(home, "out.md");
    await env.writeFile(file, "front matter body");
    await expect(env.readFile(file)).resolves.toBe("front matter body");
  });

  it("stat reports exists/readable/size/mtimeMs for a present file", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const file = join(home, "present.md");
    await fsPromises.writeFile(file, "abc", "utf8");
    const info = await env.stat(file);
    expect(info.exists).toBe(true);
    expect(info.readable).toBe(true);
    expect(info.size).toBe(3);
    expect(info.mtimeMs).toBeGreaterThan(0);
  });

  it("stat reports a clean missing shape for an absent path", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    expect(await env.stat(join(home, "absent.md"))).toEqual({
      exists: false,
      readable: false,
      size: 0,
      mtimeMs: 0,
    });
  });

  it("listFiles matches *.md recursively under the fixture home", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    await fsPromises.mkdir(join(home, "projects", "deep"), { recursive: true });
    await fsPromises.writeFile(join(home, "a.md"), "x", "utf8");
    await fsPromises.writeFile(join(home, "projects", "b.md"), "x", "utf8");
    await fsPromises.writeFile(join(home, "projects", "deep", "c.md"), "x", "utf8");
    await fsPromises.writeFile(join(home, "not-a-note.txt"), "x", "utf8");

    const files = await env.listFiles(home, "*.md");
    expect(files).toEqual([
      join(home, "a.md"),
      join(home, "projects", "b.md"),
      join(home, "projects", "deep", "c.md"),
    ]);
  });

  it("listFiles returns [] for an absent directory", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    await expect(env.listFiles(join(home, "nope"), "*.md")).resolves.toEqual([]);
  });
});

describe("NodeEnvironment which", () => {
  it("finds an executable on the injected pathEnv", async () => {
    const home = await makeFixtureHome();
    const binDir = join(home, "tools");
    const expected = await writeExecutable(binDir, "uvx", "#!/bin/sh\nexit 0\n");
    const env = new NodeEnvironment({ home, pathEnv: binDir });
    await expect(env.which("uvx")).resolves.toBe(expected);
  });

  it("falls back to ~/.local/bin even when it is not on PATH", async () => {
    const home = await makeFixtureHome();
    const expected = await writeExecutable(join(home, ".local/bin"), "uv", "#!/bin/sh\nexit 0\n");
    const env = new NodeEnvironment({ home, pathEnv: "/nonexistent-dir" });
    await expect(env.which("uv")).resolves.toBe(expected);
  });

  it("ignores non-executable files", async () => {
    const home = await makeFixtureHome();
    const binDir = join(home, "tools");
    await fsPromises.mkdir(binDir, { recursive: true });
    await fsPromises.writeFile(join(binDir, "tool"), "#!/bin/sh\n", { mode: 0o644 });
    const env = new NodeEnvironment({ home, pathEnv: binDir });
    await expect(env.which("tool")).resolves.toBeNull();
  });

  it("returns null for a command that exists nowhere", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home, pathEnv: "" });
    await expect(env.which("definitely-not-installed-xyz")).resolves.toBeNull();
  });

  it("resolves a path-form lookup only when the file is executable", async () => {
    // Pins the await on #executableFile in the path-form branch — a dropped
    // await makes the Promise itself truthy and every absolute path "found".
    const home = await makeFixtureHome();
    const binDir = join(home, "tools");
    const executable = await writeExecutable(binDir, "real-tool", "#!/bin/sh\nexit 0\n");
    await fsPromises.mkdir(binDir, { recursive: true });
    await fsPromises.writeFile(join(binDir, "plain-file"), "data", { mode: 0o644 });
    const env = new NodeEnvironment({ home, pathEnv: "" });
    await expect(env.which(executable)).resolves.toBe(executable);
    await expect(env.which(join(binDir, "plain-file"))).resolves.toBeNull();
    await expect(env.which(join(binDir, "missing-file"))).resolves.toBeNull();
  });
});

describe("NodeEnvironment spawn", () => {
  it("runs a command from the augmented PATH and captures stdout", async () => {
    const home = await makeFixtureHome();
    await writeExecutable(join(home, ".local/bin"), "fake-tool", "#!/bin/sh\necho fake-tool-ran\n");
    const env = new NodeEnvironment({ home, pathEnv: "" });
    const result = await env.spawn(["fake-tool"]);
    expect(result).toMatchObject({ code: 0, spawnError: null, timedOut: false });
    expect(result.stdout).toBe("fake-tool-ran\n");
  });

  it("captures a non-zero exit code and stderr", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const result = await env.spawn(["sh", "-c", "echo oops >&2; exit 3"]);
    expect(result.code).toBe(3);
    expect(result.stderr).toContain("oops");
  });

  it("reports spawnError instead of throwing for an unknown command", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home, pathEnv: "" });
    const result = await env.spawn(["definitely-not-installed-xyz"]);
    expect(result.code).toBeNull();
    expect(result.spawnError).toContain("definitely-not-installed-xyz");
    expect(result.timedOut).toBe(false);
  });

  it("kills a child that ignores SIGTERM — SIGKILL escalation resolves the run", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const started = Date.now();
    // The script swallows SIGTERM, so only the SIGKILL escalation path can end it.
    const result = await env.spawn(["sh", "-c", 'trap "" TERM; sleep 30'], { timeoutMs: 200 });
    const elapsed = Date.now() - started;
    expect(result.timedOut).toBe(true);
    // 200ms timeout + 1s grace; a hung child would blow past the test timeout.
    expect(elapsed).toBeLessThan(5_000);
  }, 10_000);

  it("does not kill a child that finishes before the timeout", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const result = await env.spawn(["sh", "-c", "echo quick"], { timeoutMs: 10_000 });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(0);
  });
});

describe("NodeEnvironment diskFree", () => {
  it("reports a positive byte count for an existing volume", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    const bytes = await env.diskFree(home);
    expect(bytes).not.toBeNull();
    expect(bytes as number).toBeGreaterThan(0);
  });

  it("returns null for a path that does not exist", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home });
    await expect(env.diskFree(join(home, "no", "such", "dir"))).resolves.toBeNull();
  });
});

describe("probeHttp", () => {
  const home = tmpdir();

  it("returns ok when the endpoint answers (loopback server)", async () => {
    const server = await listen((req, res) => {
      void req;
      res.writeHead(204);
      res.end();
    });
    try {
      const env = new NodeEnvironment({ home });
      await expect(env.probeHttp(url(server), 2_000)).resolves.toBe("ok");
    } finally {
      server.close();
    }
  });

  it("returns unreachable for a closed port", async () => {
    const env = new NodeEnvironment({ home });
    await expect(env.probeHttp("http://127.0.0.1:1", 2_000)).resolves.toBe("unreachable");
  });

  it("returns unreachable when the budget expires", async () => {
    const server = await listen((req, res) => {
      void req;
      setTimeout(() => {
        res.writeHead(204);
        res.end();
      }, 500);
    });
    try {
      const env = new NodeEnvironment({ home });
      await expect(env.probeHttp(url(server), 50)).resolves.toBe("unreachable");
    } finally {
      server.close();
    }
  });
});

describe("classifyProbeFailure", () => {
  it("maps unresolvable names to offline", () => {
    expect(classifyProbeFailure({ code: "ENOTFOUND" })).toBe("offline");
    expect(classifyProbeFailure({ code: "EAI_AGAIN" })).toBe("offline");
  });

  it("maps everything else to unreachable", () => {
    expect(classifyProbeFailure({ code: "ECONNREFUSED" })).toBe("unreachable");
    expect(classifyProbeFailure(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(
      "unreachable",
    );
  });
});

describe("pypiLatest", () => {
  const home = tmpdir();

  it("reads the latest version from a PyPI-shaped JSON endpoint (loopback fake)", async () => {
    const server = await listen((req, res) => {
      void req;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ info: { version: "0.23.2" } }));
    });
    try {
      const env = new NodeEnvironment({ home, pypiBase: url(server) });
      await expect(env.pypiLatest("basic-memory")).resolves.toBe("0.23.2");
    } finally {
      server.close();
    }
  });

  it("returns null when the package is unknown (404)", async () => {
    const server = await listen((req, res) => {
      void req;
      res.writeHead(404);
      res.end();
    });
    try {
      const env = new NodeEnvironment({ home, pypiBase: url(server) });
      await expect(env.pypiLatest("no-such-package")).resolves.toBeNull();
    } finally {
      server.close();
    }
  });

  it("returns null when the endpoint is unreachable", async () => {
    const env = new NodeEnvironment({ home, pypiBase: "http://127.0.0.1:1" });
    await expect(env.pypiLatest("basic-memory")).resolves.toBeNull();
  });
});

describe("NodeEnvironment pathIncludesDir", () => {
  it("reports a directory the configured PATH contains", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home, pathEnv: `${home}/.local/bin:/somewhere-else` });
    await expect(env.pathIncludesDir(`${home}/.local/bin`)).resolves.toBe(true);
  });

  it("ignores trailing slashes on either side", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home, pathEnv: "/nonexistent-dir/" });
    await expect(env.pathIncludesDir("/nonexistent-dir")).resolves.toBe(true);
  });

  it("does not count the ~/.local/bin fallback as PATH membership", async () => {
    const home = await makeFixtureHome();
    const env = new NodeEnvironment({ home, pathEnv: "" });
    await expect(env.pathIncludesDir(`${home}/.local/bin`)).resolves.toBe(false);
  });
});
