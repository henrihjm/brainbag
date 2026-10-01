// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import http from "node:http";
import net from "node:net";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppServer } from "../src/server.js";
import { ensureToken } from "../src/token.js";
import { Vault } from "../src/vault.js";
import { DEFAULT_LIMIT, MAX_LIMIT } from "../src/recall.js";

// Integration: boots the real server against a temp vault and exercises the
// acceptance criteria from the spec — composer output on disk, dedupe,
// recall, hardening (401/403/loopback bind), and CORS.

interface RawResponse {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

const servers: http.Server[] = [];
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function listen(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

async function bootServer(vaultPath: string, now: () => Date = () => new Date()): Promise<{
  baseUrl: string;
  token: string;
  tokenPath: string;
}> {
  const tokenPath = path.join(await makeTempDir("brainbag-token-"), "local-api-token");
  const { token } = await ensureToken(tokenPath);
  const server = createAppServer({
    config: { port: 0, vaultPath, tokenPath },
    vault: new Vault(vaultPath),
    token,
    now,
  });
  servers.push(server);
  return { baseUrl: await listen(server), token, tokenPath };
}

function rawRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path: reqPath, headers },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body, headers: res.headers }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function getNonLoopbackIPv4(): string | undefined {
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family === "IPv4" && !info.internal) return info.address;
    }
  }
  return undefined;
}

/**
 * True when nothing serves our API on `host:port`: connection refused, timed
 * out, reset, or answered by something that is not our server. Sandbox and
 * CI network stacks differ in how a refused outbound connect behaves
 * (transparent proxies may accept first and reset later), so the security
 * assertion is "our server does not respond externally", not "the TCP
 * connect itself fails". The strict bind-address check lives in the test.
 */
function externalConnectUnserved(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(1500);
    let sawHealth = false;
    socket.on("connect", () => {
      socket.write(`GET /v1/health HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    });
    socket.on("data", (chunk: Buffer) => {
      if (chunk.toString("utf8").includes('"status":"ok"')) sawHealth = true;
    });
    const finish = (unserved: boolean): void => {
      socket.destroy();
      resolve(unserved);
    };
    socket.on("error", () => finish(true));
    socket.on("timeout", () => finish(true));
    socket.on("close", () => finish(!sawHealth));
  });
}

const SELECTION_PAYLOAD = {
  kind: "selection",
  sourceUrl: "https://www.inkandswitch.com/local-first/",
  sourceTitle: "Local-first software",
  selectionText: "the quoted passage",
  summary: "Keeps the authoritative copy on the user's device.",
  summaryEngine: "extractive",
  tags: ["research"],
};

describe("local-api integration", () => {
  let baseUrl: string;
  let token: string;
  let tokenPath: string;
  let vaultDir: string;
  const now = () => new Date("2026-09-24T21:04:11Z");

  beforeAll(async () => {
    vaultDir = await makeTempDir("brainbag-vault-");
    ({ baseUrl, token, tokenPath } = await bootServer(vaultDir, now));
  });

  afterAll(async () => {
    await Promise.all(
      servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
    );
    await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  async function post(payload: unknown, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/v1/notes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...headers,
      },
      body: JSON.stringify(payload),
    });
  }

  describe("health", () => {
    it("answers without a token", async () => {
      const res = await fetch(`${baseUrl}/v1/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: string; version: string; vault: object };
      expect(body.status).toBe("ok");
      expect(typeof body.version).toBe("string");
      expect(body.vault).toEqual({ path: vaultDir, exists: true });
    });

    it("reports degraded when the vault is missing", async () => {
      const missing = path.join(await makeTempDir("brainbag-missing-"), "absent");
      const { baseUrl: missingUrl } = await bootServer(missing, now);
      const missingHealth = await fetch(`${missingUrl}/v1/health`);
      const missingBody = (await missingHealth.json()) as {
        status: string;
        vault: { exists: boolean; path: string };
      };
      expect(missingBody.status).toBe("degraded");
      expect(missingBody.vault.exists).toBe(false);
      expect(missingBody.vault.path).toBe(missing);
    });
  });

  describe("hardening", () => {
    it("rejects missing and wrong tokens with 401", async () => {
      const noToken = await fetch(`${baseUrl}/v1/notes`);
      expect(noToken.status).toBe(401);
      expect(await noToken.json()).toEqual({
        error: `Token rejected — paste it from ${tokenPath}`,
      });

      const wrong = await post(SELECTION_PAYLOAD, { Authorization: "Bearer nope" });
      expect(wrong.status).toBe(401);
    });

    it("rejects a spoofed non-loopback Host with 403", async () => {
      const res = await rawRequest(
        (servers[0]?.address() as AddressInfo).port,
        "GET",
        "/v1/health",
        { Host: "evil.example" },
      );
      expect(res.status).toBe(403);
    });

    it("accepts loopback Host forms", async () => {
      const port = (servers[0]?.address() as AddressInfo).port;
      for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
        const res = await rawRequest(port, "GET", "/v1/health", { Host: host });
        expect(res.status).toBe(200);
      }
    });

    it("binds only to loopback", async () => {
      const addr = servers[0]?.address() as AddressInfo;
      expect(addr.address).toBe("127.0.0.1");
      const external = getNonLoopbackIPv4();
      if (external === undefined) return; // no external interface in this sandbox
      expect(await externalConnectUnserved(external, addr.port)).toBe(true);
    });

    it("allows CORS preflight and reflects extension origins only", async () => {
      const chrome = "chrome-extension://abcdefghijklmnop";
      const preflight = await fetch(`${baseUrl}/v1/notes`, {
        method: "OPTIONS",
        headers: { Origin: chrome, "Access-Control-Request-Method": "POST" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(chrome);
      expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain(
        "Authorization",
      );

      const firefox = "moz-extension://uuid-here";
      const health = await fetch(`${baseUrl}/v1/health`, { headers: { Origin: firefox } });
      expect(health.headers.get("Access-Control-Allow-Origin")).toBe(firefox);

      const evil = await fetch(`${baseUrl}/v1/notes`, {
        headers: { Origin: "https://evil.example" },
      });
      expect(evil.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(evil.status).toBe(401); // still protected, just not CORS-enabled for it
    });

    it("rejects malformed request bodies with 400", async () => {
      expect((await post("not json at all" as unknown as object)).status).toBe(400);
      expect((await post({ ...SELECTION_PAYLOAD, kind: "both" })).status).toBe(400);
      expect(
        (await post({ ...SELECTION_PAYLOAD, sourceUrl: "ftp://example.com" })).status,
      ).toBe(400);
      expect(
        (await post({ ...SELECTION_PAYLOAD, selectionText: undefined })).status,
      ).toBe(400);
    });

    it("rejects oversized bodies with 413", async () => {
      const huge = {
        ...SELECTION_PAYLOAD,
        selectionText: "x".repeat(11 * 1024 * 1024),
      };
      expect((await post(huge)).status).toBe(413);
    });

    it("answers 404 on unknown routes", async () => {
      const res = await fetch(`${baseUrl}/v1/nope`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("capture, dedupe, and recall round-trip", () => {
    it("writes the expected frontmatter and body to the vault", async () => {
      const res = await post(SELECTION_PAYLOAD);
      expect(res.status).toBe(201);
      const created = (await res.json()) as {
        action: string;
        permalink: string;
        filePath: string;
      };
      expect(created.action).toBe("created");
      expect(created.permalink).toBe("web/local-first-software");
      expect(created.filePath).toBe(path.join(vaultDir, "web", "local-first-software.md"));

      const file = await fs.readFile(created.filePath, "utf8");
      const sourceHash = file.match(/source-hash: ([0-9a-f]{64})/)?.[1];
      expect(sourceHash).toBeDefined();
      expect(file).toBe(
        [
          "---",
          "title: Local-first software",
          "type: note",
          "permalink: web/local-first-software",
          "tags: [web, inkandswitch.com, research]",
          "created: 2026-09-24T21:04:11Z",
          `source-hash: ${sourceHash}`,
          "---",
          "",
          "> Saved from [Local-first software](<https://www.inkandswitch.com/local-first/>) on 2026-09-24.",
          "",
          "## Summary",
          "",
          "Keeps the authoritative copy on the user's device.",
          "",
          "## Selection",
          "",
          "> the quoted passage",
          "",
          "- [source] inkandswitch.com",
          "",
        ].join("\n"),
      );
    });

    it("returns the existing note for a duplicate payload", async () => {
      const before = await fs.readdir(path.join(vaultDir, "web"));
      const res = await post(SELECTION_PAYLOAD);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { action: string; permalink: string };
      expect(body.action).toBe("existing");
      expect(body.permalink).toBe("web/local-first-software");
      expect(await fs.readdir(path.join(vaultDir, "web"))).toEqual(before);
    });

    it("keeps a different selection from the same page as a -2 note", async () => {
      const res = await post({
        ...SELECTION_PAYLOAD,
        selectionText: "a different passage",
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { permalink: string };
      expect(body.permalink).toBe("web/local-first-software-2");
    });

    it("saves a page capture without a selection block", async () => {
      const res = await post({
        kind: "page",
        sourceUrl: "https://example.com/wiki/Memory",
        sourceTitle: "Memory - Wikipedia",
        summary: "Sensory, short-term, and long-term stores.",
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { permalink: string };
      expect(body.permalink).toBe("web/memory-wikipedia");
      const file = await fs.readFile(path.join(vaultDir, "web", "memory-wikipedia.md"), "utf8");
      expect(file).toContain("## Summary");
      expect(file).not.toContain("## Selection");
      expect(file).toContain("- [source] example.com");
    });

    it("finds notes by token and returns [] on a miss", async () => {
      const hit = await fetch(`${baseUrl}/v1/notes?q=memory&limit=${DEFAULT_LIMIT}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(hit.status).toBe(200);
      const results = (await hit.json()) as Array<{ permalink: string; snippet: string }>;
      expect(results.some((r) => r.permalink === "web/memory-wikipedia")).toBe(true);
      expect(results[0]?.snippet.length).toBeGreaterThan(0);

      const miss = await fetch(`${baseUrl}/v1/notes?q=zzzqqq`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(miss.status).toBe(200);
      expect(await miss.json()).toEqual([]);
    });

    it("returns the recency list for an empty query and honors the limit", async () => {
      const recent = await fetch(`${baseUrl}/v1/notes`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const results = (await recent.json()) as Array<{ permalink: string }>;
      expect(results.length).toBeGreaterThanOrEqual(3);
      expect(results.length).toBeLessThanOrEqual(DEFAULT_LIMIT);

      const limited = await fetch(`${baseUrl}/v1/notes?limit=1`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(((await limited.json()) as unknown[]).length).toBe(1);

      const tooBig = await fetch(`${baseUrl}/v1/notes?limit=${MAX_LIMIT + 1}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(tooBig.status).toBe(400);
    });

    it("serves note detail by permalink, including %2F paths", async () => {
      const direct = await fetch(`${baseUrl}/v1/notes/web/memory-wikipedia`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(direct.status).toBe(200);
      const detail = (await direct.json()) as { markdown: string; sourceUrl: string };
      expect(detail.markdown).toContain("> Saved from [Memory - Wikipedia]");
      expect(detail.sourceUrl).toBe("https://example.com/wiki/Memory");

      const encoded = await fetch(`${baseUrl}/v1/notes/web%2Fmemory-wikipedia`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(encoded.status).toBe(200);

      const missing = await fetch(`${baseUrl}/v1/notes/web/never-saved`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(missing.status).toBe(404);
    });

    it("refuses writes with 503 when the vault is missing", async () => {
      const missing = path.join(await makeTempDir("brainbag-missing-"), "absent");
      const { baseUrl: missingUrl, token: missingToken } = await bootServer(missing, now);
      const res = await fetch(`${missingUrl}/v1/notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${missingToken}`,
        },
        body: JSON.stringify(SELECTION_PAYLOAD),
      });
      expect(res.status).toBe(503);
      const errorBody = (await res.json()) as { error: string };
      expect(errorBody.error).toContain("vault directory not found");
      expect(errorBody.error).toContain(missing);
    });
  });
});
