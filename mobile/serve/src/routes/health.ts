import type { FastifyInstance } from "fastify";
import type { ServeConfig } from "../config.js";
import type { WatcherState } from "../types.js";

export interface HealthRouteDeps {
  readonly config: ServeConfig;
  readonly watcherState: () => WatcherState;
}

export function registerHealthRoutes(
  app: FastifyInstance,
  deps: HealthRouteDeps,
): void {
  app.get("/api/health", async () => ({
    ok: true,
    watcher: deps.watcherState(),
    vault: deps.config.vaultRoot,
  }));
}
