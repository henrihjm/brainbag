import { mkdir } from "node:fs/promises";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { CaptureJournal } from "./journal.js";
import { probeChild, searchNotes } from "./mcp-client.js";
import { McpSupervisor } from "./supervisor.js";
import { vaultHasFile } from "./vault.js";

/**
 * Entrypoint for `brainbag serve`: resolve config, load the journal, start
 * supervising the basic-memory child, then serve the API on loopback. The
 * child is started before the listener so `/api/health` can report its
 * watcher state from the first request.
 */
export async function main(
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const config = loadConfig(env);
  await mkdir(config.vaultRoot, { recursive: true });
  const journal = await CaptureJournal.load(config.journalPath);

  const mcp = {
    baseUrl: `http://127.0.0.1:${config.mcpPort}`,
    timeoutMs: config.searchTimeoutMs,
  };
  const supervisor = new McpSupervisor({
    // Loopback bind for the child too: basic-memory defaults to 0.0.0.0.
    command: [
      "basic-memory",
      "mcp",
      "--transport",
      "streamable-http",
      "--host",
      "127.0.0.1",
      "--port",
      String(config.mcpPort),
    ],
    probe: () => probeChild(mcp),
    onLog: (line) => console.error(`[basic-memory] ${line}`),
  });

  const app = await buildApp({
    config,
    journal,
    logLevel: env.BRAINBAG_LOG_LEVEL ?? "info",
    watcherState: () => supervisor.getState(),
    search: (query) =>
      searchNotes(query, {
        ...mcp,
        pathExists: (relPath) => vaultHasFile(config.vaultRoot, relPath),
      }),
    staticRoot: config.staticRoot ?? undefined,
  });

  supervisor.start();
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (err) {
    await supervisor.stop();
    throw err;
  }
  console.log(
    `brainbag serve listening on http://${config.host}:${config.port} (vault: ${config.vaultRoot})`,
  );

  const shutdown = (): void => {
    void Promise.allSettled([app.close(), supervisor.stop()]).then(() =>
      process.exit(0),
    );
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main(process.env).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
