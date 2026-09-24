// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { ConfigError, parseConfig, usage } from "./config.js";
import type { LocalApiConfig } from "./config.js";
import { ensureToken } from "./token.js";
import { Vault } from "./vault.js";
import { createAppServer } from "./server.js";
import { SERVER_VERSION } from "./version.js";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage());
    return;
  }

  let config: LocalApiConfig;
  try {
    config = parseConfig(argv);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`brainbag local-api: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  const { token, generated } = await ensureToken(config.tokenPath);
  const vault = new Vault(config.vaultPath);
  const vaultExists = await vault.exists();

  console.log(`brainbag local-api ${SERVER_VERSION}`);
  console.log(
    `vault: ${config.vaultPath}${vaultExists ? "" : " (missing — writes will be refused, recall returns empty)"}`,
  );
  console.log(
    `token file: ${config.tokenPath}${generated ? " (generated now, printed once below)" : ""}`,
  );

  const server = createAppServer({ config, vault, token });
  server.on("error", (err: NodeJS.ErrnoException) => {
    console.error(`brainbag local-api: ${err.message}`);
    process.exit(1);
  });
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`listening on http://127.0.0.1:${config.port}`);
    if (generated) console.log(`token: ${token}`);
  });

  const shutdown = (): void => {
    server.close(() => {
      process.exit(0);
    });
    // If keep-alive sockets hold the server open, leave anyway.
    setTimeout(() => process.exit(0), 2_000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
