import { type AddressInfo } from 'node:net';
import type { BotConfig } from './config/config.js';
import { NoteStore } from './store/noteStore.js';
import { SearchIndex, type SearchIndexOptions } from './search/searchIndex.js';
import { loadOrCreateToken } from './api/token.js';
import { createVaultServer } from './api/server.js';

/**
 * brainbag-bot — single-binary entry point.
 *
 * This binary hosts the local vault API, the shared command core, the
 * Slack/Discord adapters, and the digest scheduler. Spec: "Brainbag bots spec
 * — /remember, /recall, scheduled digests". This PR wires the vault API layer
 * (store, search index, loopback HTTP server); adapters and the scheduler
 * join the boot sequence in later PRs.
 */
export const VERSION = '0.0.1';

export interface RunningBot {
  /** The actual bound port (useful when config sets port 0 for an ephemeral port). */
  port: number;
  /** Stop the API server and the search watcher. */
  close(): Promise<void>;
}

export interface BootOptions {
  /** Override watcher options in tests (e.g. short polling intervals). */
  searchOptions?: SearchIndexOptions;
}

/**
 * Composition root: assert the store, start the watcher-fed search index,
 * load or create the API token, and listen on the loopback bind from config.
 * Any boot failure throws — the binary refuses to start with a plain-language
 * error rather than running against a broken store (spec failure table).
 */
export async function boot(
  config: BotConfig,
  options: BootOptions = {},
): Promise<RunningBot> {
  const store = await NoteStore.create(config.store_path);
  const searchIndex = await SearchIndex.create(store, options.searchOptions);
  const token = await loadOrCreateToken(config.api.token_file);
  const server = createVaultServer({ store, searchIndex, token });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.api.port, config.api.bind, () => resolve());
  });
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      await searchIndex.close();
      await new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) =>
          error === undefined ? resolve() : reject(error),
        );
      });
    },
  };
}
