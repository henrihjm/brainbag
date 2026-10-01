// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import type { LocalApiConfig } from "./config.js";
import { SERVER_VERSION, MAX_BODY_BYTES } from "./version.js";
import type { HealthReport } from "./types.js";
import { captureNote, validateCapture, VaultUnavailableError, ValidationError } from "./capture.js";
import { parseLimit, recallDetail, searchVault, RecallError } from "./recall.js";
import type { Vault } from "./vault.js";

// The hardened HTTP surface. Order matters and is intentional:
//   Host check (403, DNS-rebinding guard) → CORS/OPTIONS → health (no auth)
//   → bearer token (401) → routing.
// The server binds 127.0.0.1 only and makes no outbound connections.

export interface AppContext {
  config: LocalApiConfig;
  vault: Vault;
  token: string;
  /** Injectable clock for tests; wall clock in production. */
  now?: () => Date;
}

export function createAppServer(ctx: AppContext): http.Server {
  return http.createServer((req, res) => {
    void route(ctx, req, res).catch((err: unknown) => {
      // Last-resort boundary: log and answer 500 rather than leave the
      // socket hanging. Handler code maps its own known errors.
      console.error(err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "internal server error" });
      } else {
        res.end();
      }
    });
  });
}

async function route(
  ctx: AppContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const allowOrigin = extensionOrigin(req.headers["origin"]);
  const send = (
    status: number,
    body?: unknown,
    extraHeaders?: Record<string, string | number>,
  ): void => {
    sendJson(res, status, body, allowOrigin, extraHeaders);
  };

  if (!isLoopbackHost(req.headers["host"])) {
    return send(403, { error: "Host header must be loopback (DNS-rebinding guard)" });
  }
  // CORS preflight carries no Authorization header — answer it before auth.
  if (req.method === "OPTIONS") {
    return send(204);
  }

  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://127.0.0.1");
  } catch {
    return send(400, { error: "malformed request path" });
  }
  const pathname = url.pathname;

  if (pathname === "/v1/health") {
    if (req.method !== "GET") {
      return send(405, { error: "method not allowed" }, { Allow: "GET" });
    }
    return send(200, await healthReport(ctx));
  }

  if (!tokenOk(req.headers["authorization"], ctx.token)) {
    return send(401, { error: `Token rejected — paste it from ${ctx.config.tokenPath}` });
  }

  if (pathname === "/v1/notes" || pathname === "/v1/notes/") {
    if (req.method === "POST") {
      return handleCapture(ctx, req, send);
    }
    if (req.method === "GET") {
      return handleSearch(ctx, url, send);
    }
    return send(405, { error: "method not allowed" }, { Allow: "GET, POST" });
  }

  if (pathname.startsWith("/v1/notes/")) {
    if (req.method !== "GET") {
      return send(405, { error: "method not allowed" }, { Allow: "GET" });
    }
    // Permalinks contain `/` (web/<slug>), so everything after the prefix is
    // the permalink — raw slashes and %2F both decode to the same key.
    const permalink = decodePermalink(pathname.slice("/v1/notes/".length));
    const detail = await recallDetail(ctx.vault, permalink);
    if (detail === undefined) {
      return send(404, { error: `no note with permalink ${permalink}` });
    }
    return send(200, detail);
  }

  return send(404, { error: "not found" });
}

type Send = (status: number, body?: unknown, extraHeaders?: Record<string, string | number>) => void;

async function handleCapture(ctx: AppContext, req: http.IncomingMessage, send: Send): Promise<void> {
  const { body, tooLarge } = await readBody(req, MAX_BODY_BYTES);
  if (tooLarge) {
    return send(413, { error: `request body exceeds ${MAX_BODY_BYTES} bytes` });
  }
  let parsed: unknown;
  if (body !== "") {
    try {
      parsed = JSON.parse(body);
    } catch {
      return send(400, { error: "request body must be valid JSON" });
    }
  }
  try {
    const request = validateCapture(parsed);
    const { status, result } = await captureNote(ctx.vault, request, ctx.now?.());
    return send(status, result);
  } catch (err) {
    if (err instanceof ValidationError) {
      return send(400, { error: err.message, field: err.field });
    }
    if (err instanceof VaultUnavailableError) {
      return send(503, { error: err.message });
    }
    throw err;
  }
}

async function handleSearch(ctx: AppContext, url: URL, send: Send): Promise<void> {
  try {
    const query = url.searchParams.get("q") ?? "";
    const limit = parseLimit(url.searchParams.get("limit"));
    const results = await searchVault(ctx.vault, query, limit, ctx.now?.().getTime() ?? Date.now());
    return send(200, results);
  } catch (err) {
    if (err instanceof RecallError) {
      return send(err.status, { error: err.message });
    }
    throw err;
  }
}

async function healthReport(ctx: AppContext): Promise<HealthReport> {
  const exists = await ctx.vault.exists();
  return {
    status: exists ? "ok" : "degraded",
    version: SERVER_VERSION,
    vault: { path: ctx.vault.root, exists },
  };
}

/** Loopback forms only, with or without port. A spoofed Host (DNS rebinding)
 * must fail closed. */
export function isLoopbackHost(host: string | undefined): boolean {
  if (host === undefined) return false;
  const bare = host.toLowerCase().replace(/:\d+$/, "");
  return bare === "127.0.0.1" || bare === "localhost" || bare === "[::1]" || bare === "::1";
}

/** Reflect the origin back only for browser-extension origins. */
export function extensionOrigin(origin: string | undefined): string | undefined {
  if (
    origin !== undefined &&
    (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://"))
  ) {
    return origin;
  }
  return undefined;
}

/** Constant-time bearer comparison: hash both sides so length never leaks. */
export function tokenOk(header: string | undefined, expected: string): boolean {
  if (header === undefined) return false;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const given = match?.[1];
  if (given === undefined) return false;
  const givenHash = createHash("sha256").update(given).digest();
  const wantHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(givenHash, wantHash);
}

function decodePermalink(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    // Malformed escapes: fall back to the raw string rather than 500.
    return raw;
  }
}

interface ReadResult {
  body: string;
  tooLarge: boolean;
}

function readBody(req: http.IncomingMessage, maxBytes: number): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        // Keep draining (the client is mid-send) but discard the rest.
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      resolve({ body: Buffer.concat(chunks).toString("utf8"), tooLarge });
    });
    req.on("error", reject);
  });
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body?: unknown,
  allowOrigin?: string,
  extraHeaders?: Record<string, string | number>,
): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(extraHeaders ?? {}),
  };
  if (allowOrigin !== undefined) {
    headers["Access-Control-Allow-Origin"] = allowOrigin;
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Vary"] = "Origin";
  }
  const payload = body === undefined ? undefined : JSON.stringify(body);
  if (payload !== undefined) {
    headers["Content-Length"] = Buffer.byteLength(payload);
  }
  res.writeHead(status, headers);
  res.end(payload);
}
