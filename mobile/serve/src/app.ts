import { existsSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { ServeConfig } from "./config.js";
import type { SearchResult } from "./mcp-client.js";
import type { CaptureJournal } from "./journal.js";
import { registerCaptureRoutes } from "./routes/captures.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerNoteRoutes } from "./routes/notes.js";
import { registerSearchRoutes } from "./routes/search.js";
import { VaultPathError } from "./vault.js";
import type { WatcherState } from "./types.js";

export interface AppDeps {
  readonly config: ServeConfig;
  readonly journal: CaptureJournal;
  readonly watcherState: () => WatcherState;
  readonly search: (query: string) => Promise<SearchResult[]>;
  /** Serves the built PWA bundle when the wiring task provides one. */
  readonly staticRoot?: string;
  readonly logLevel?: string;
}

/**
 * Composition root for the `brainbag serve` API. Every handler receives its
 * dependencies through closures — no module-level singletons — so tests build
 * a fully wired app against a temp vault with no ports bound.
 */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logLevel ? { level: deps.logLevel } : false,
  });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof VaultPathError) {
      return reply.code(400).send({ error: error.message });
    }
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) app.log.error(error);
    return reply.code(statusCode).send({ error: error.message });
  });

  registerCaptureRoutes(app, deps);
  registerNoteRoutes(app, deps);
  registerSearchRoutes(app, deps);
  registerHealthRoutes(app, deps);
  await registerStatic(app, deps);

  return app;
}

async function registerStatic(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  const staticRoot = deps.staticRoot;
  const hasBundle =
    staticRoot !== undefined && existsSync(join(staticRoot, "index.html"));
  if (staticRoot !== undefined && !hasBundle) {
    app.log.warn(
      { staticRoot },
      "static root has no index.html — serving the API only",
    );
  }

  if (hasBundle && staticRoot !== undefined) {
    await app.register(fastifyStatic, { root: staticRoot, wildcard: false });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/")) {
      return reply.code(404).send({ error: "not found" });
    }
    if (hasBundle && staticRoot !== undefined) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: "not found" });
  });
}
