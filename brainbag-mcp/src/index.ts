import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { RecallIndex } from "./recallIndex.js";
import { createServer } from "./server.js";
import { StoreWatcher } from "./watcher.js";

/**
 * Entry point: resolve config (fail fast on a missing store, naming the fix),
 * build the recall index from a full store scan, then serve MCP over stdio
 * with the store watcher refreshing the index on later changes. Nothing but
 * protocol frames ever reaches stdout.
 */
async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const index = await RecallIndex.build(config.storeDir);

  const server = createServer(index);

  // The SDK transport never subscribes to stdin "end", and the store
  // watcher's open handles keep the event loop ref'd — without this, the
  // server lingers after the client disconnects. When stdin closes, drain
  // pending stdout frames (the last response must not be truncated by
  // process.exit) and exit.
  process.stdin.once("end", () => {
    process.stdout.write("", () => {
      process.exit(0);
    });
  });

  await server.connect(new StdioServerTransport());

  // Boot reads the store directly; from here on, coalesced watcher events
  // drive rescans. Not bound to a variable — the transport keeps the process
  // alive, and the watcher's open handles ride along.
  await StoreWatcher.start({
    storeDir: config.storeDir,
    onRefresh: () => {
      void index.rescan();
    },
  });
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.name === "ConfigError") {
    console.error(error.message);
  } else {
    console.error(
      `brainbag-mcp: unexpected startup error: ${
        error instanceof Error ? (error.stack ?? error.message) : String(error)
      }`,
    );
  }
  process.exit(1);
});
