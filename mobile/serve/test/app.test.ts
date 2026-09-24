import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppDeps } from "../src/app.js";
import type { ServeConfig } from "../src/config.js";
import { CaptureJournal } from "../src/journal.js";
import { McpChildDownError, type SearchResult } from "../src/mcp-client.js";

async function makeApp(overrides?: Partial<AppDeps>): Promise<{
  app: FastifyInstance;
  vault: string;
  cleanup: () => Promise<void>;
}> {
  const vault = await mkdtemp(join(tmpdir(), "serve-api-"));
  const config: ServeConfig = {
    host: "127.0.0.1",
    port: 0,
    vaultRoot: vault,
    journalPath: join(vault, "journal.json"),
    staticRoot: null,
    mcpPort: 0,
    searchTimeoutMs: 1_000,
  };
  const journal = await CaptureJournal.load(config.journalPath);
  const app = await buildApp({
    config,
    journal,
    watcherState: () => "up",
    search: async () => [],
    ...overrides,
  });
  return {
    app,
    vault,
    cleanup: async () => {
      await app.close();
      await rm(vault, { recursive: true, force: true });
    },
  };
}

describe("POST /api/captures", () => {
  let vault: string;
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const made = await makeApp();
    app = made.app;
    vault = made.vault;
    cleanup = made.cleanup;
  });

  afterEach(async () => {
    await cleanup();
  });

  it("writes the note and answers with the vault-relative path", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/captures",
      payload: {
        id: "apitest-00000001",
        title: "Queue flush ordering",
        text: "Oldest first.",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      id: "apitest-00000001",
      status: "written",
      file: "captures/queue-flush-ordering.md",
    });
    const onDisk = await readFile(
      join(vault, "captures/queue-flush-ordering.md"),
      "utf8",
    );
    expect(onDisk).toContain('title: "Queue flush ordering"');
    expect(onDisk).toContain("Oldest first.");
  });

  it("defaults the folder to captures", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/captures",
      payload: { id: "apitest-00000002", text: "no folder given" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ file: string }>().file).toMatch(/^captures\//);
  });

  it("dedupes a retried POST: same id, exactly one file", async () => {
    const payload = {
      method: "POST",
      url: "/api/captures",
      payload: {
        id: "apitest-00000003",
        title: "Once only",
        text: "The thought, kept.",
      },
    } as const;
    const first = await app.inject(payload);
    const second = await app.inject(payload);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    const captures = await readdir(join(vault, "captures"));
    expect(captures.filter((name) => name.endsWith(".md"))).toHaveLength(1);
  });

  it("rejects folder traversal, absolute folders, and symlink escapes with 400", async () => {
    const post = (id: string, folder: string) =>
      app.inject({
        method: "POST",
        url: "/api/captures",
        payload: { id, text: "escape attempt", folder },
      });

    const traversal = await post("apitest-00000004", "../../etc");
    expect(traversal.statusCode).toBe(400);
    expect(traversal.json().error).toMatch(/\.\./);

    const absolute = await post("apitest-00000005", "/etc/passwd");
    expect(absolute.statusCode).toBe(400);

    const outside = await mkdtemp(join(tmpdir(), "serve-outside-"));
    try {
      await symlink(outside, join(vault, "link"));
      const escaped = await post("apitest-00000006", "link");
      expect(escaped.statusCode).toBe(400);
      expect(escaped.json().error).toMatch(/escapes the vault/);
      // Nothing was written outside the vault.
      await expect(readdir(outside)).resolves.toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("rejects malformed bodies with 400", async () => {
    const send = async (payload: unknown): Promise<number> =>
      (
        await app.inject({
          method: "POST",
          url: "/api/captures",
          payload: payload as object,
        })
      ).statusCode;

    expect(await send({ id: "short", text: "x" })).toBe(400);
    expect(await send({ id: "apitest-00000007" })).toBe(400);
    // A JSON string body is rejected at Fastify's parse layer (415) before the
    // schema runs; both are 4xx JSON rejections of a non-object body.
    const stringBody = await app.inject({
      method: "POST",
      url: "/api/captures",
      payload: "just a string",
    });
    expect([400, 415]).toContain(stringBody.statusCode);
  });
});

describe("GET /api/notes and /api/notes/*", () => {
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const made = await makeApp();
    app = made.app;
    cleanup = made.cleanup;
    await mkdir(join(made.vault, "notes"), { recursive: true });
    await writeFile(
      join(made.vault, "notes/old.md"),
      '---\ntitle: "Old Note"\n---\n\nOlder body.\n',
      "utf8",
    );
    await writeFile(join(made.vault, "notes/new.md"), "Newest body.\n", "utf8");
    const oldTime = new Date("2026-01-01T00:00:00Z");
    const newTime = new Date("2026-06-01T00:00:00Z");
    await utimes(join(made.vault, "notes/old.md"), oldTime, oldTime);
    await utimes(join(made.vault, "notes/new.md"), newTime, newTime);
  });

  afterEach(async () => {
    await cleanup();
  });

  it("lists notes newest first with frontmatter titles", async () => {
    const res = await app.inject({ method: "GET", url: "/api/notes" });
    expect(res.statusCode).toBe(200);
    const notes = res.json<{ path: string; title: string }[]>();
    expect(notes.map((note) => note.path)).toEqual([
      "notes/new.md",
      "notes/old.md",
    ]);
    expect(notes[1]?.title).toBe("Old Note");
  });

  it("returns 404 with a JSON error for unknown notes", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/notes/notes/absent.md",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBeDefined();
  });

  it("rejects encoded traversal note paths with 400", async () => {
    // Percent-encoded so the wildcard handler itself receives the traversal —
    // the plain '../' form is normalized by the HTTP layer before routing.
    const res = await app.inject({
      method: "GET",
      url: "/api/notes/%2e%2e%2fsecret.md",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBeDefined();
  });
});

describe("GET /api/search", () => {
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;

  afterEach(async () => {
    await cleanup();
  });

  it("proxies to the injected search function", async () => {
    const search = vi.fn(async (): Promise<SearchResult[]> => [
      { path: "captures/a.md", title: "A", score: 1.5 },
    ]);
    const made = await makeApp({ search });
    app = made.app;
    cleanup = made.cleanup;

    const res = await app.inject({
      method: "GET",
      url: "/api/search?q=attention",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { path: "captures/a.md", title: "A", score: 1.5 },
    ]);
    expect(search).toHaveBeenCalledWith("attention");
  });

  it("answers 503 with a visible error when the child is down", async () => {
    const made = await makeApp({
      search: async () => {
        throw new McpChildDownError("connection refused");
      },
    });
    app = made.app;
    cleanup = made.cleanup;

    const res = await app.inject({
      method: "GET",
      url: "/api/search?q=attention",
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatch(/child is down/);
  });

  it("maps unexpected search failures to 500 with a JSON error", async () => {
    const made = await makeApp({
      search: async () => {
        throw new Error("boom");
      },
    });
    app = made.app;
    cleanup = made.cleanup;

    const res = await app.inject({
      method: "GET",
      url: "/api/search?q=attention",
    });
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe("boom");
  });

  it("rejects a missing query with 400", async () => {
    const made = await makeApp();
    app = made.app;
    cleanup = made.cleanup;
    const res = await app.inject({ method: "GET", url: "/api/search" });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /api/health", () => {
  it("reports ok, watcher state, and vault", async () => {
    const made = await makeApp({ watcherState: () => "down" });
    try {
      const res = await made.app.inject({ method: "GET", url: "/api/health" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        ok: true,
        watcher: "down",
        vault: made.vault,
      });
    } finally {
      await made.cleanup();
    }
  });
});

describe("fallback behavior", () => {
  it("answers unknown API routes with JSON 404", async () => {
    const made = await makeApp();
    try {
      const res = await made.app.inject({ method: "GET", url: "/api/nope" });
      expect(res.statusCode).toBe(404);
      expect(res.headers["content-type"]).toContain("application/json");
      expect(res.json().error).toBeDefined();
    } finally {
      await made.cleanup();
    }
  });

  it("serves the static bundle with SPA fallback when configured", async () => {
    const staticDir = await mkdtemp(join(tmpdir(), "serve-static-root-"));
    try {
      await writeFile(
        join(staticDir, "index.html"),
        "<html>brainbag pwa</html>",
        "utf8",
      );
      await writeFile(join(staticDir, "app.js"), "console.log(1)", "utf8");
      const made = await makeApp({ staticRoot: staticDir });
      const app = made.app;
      try {
        const root = await app.inject({ method: "GET", url: "/" });
        expect(root.statusCode).toBe(200);
        expect(root.body).toContain("brainbag pwa");

        const spa = await app.inject({ method: "GET", url: "/browse" });
        expect(spa.statusCode).toBe(200);
        expect(spa.body).toContain("brainbag pwa");

        const asset = await app.inject({ method: "GET", url: "/app.js" });
        expect(asset.statusCode).toBe(200);
        expect(asset.body).toContain("console.log(1)");

        const apiMiss = await app.inject({ method: "GET", url: "/api/nope" });
        expect(apiMiss.statusCode).toBe(404);
        expect(apiMiss.json().error).toBeDefined();
      } finally {
        await app.close();
        await rm(made.vault, { recursive: true, force: true });
      }
    } finally {
      await rm(staticDir, { recursive: true, force: true });
    }
  });
});
