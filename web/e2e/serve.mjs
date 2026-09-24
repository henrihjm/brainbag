// Playwright webServer command: boot the REAL brainbag binary against the
// fixture store. The static export must already be built (web/out) and the
// binary compiled with `cargo build -p brainbag --features embed` so it serves
// the embedded dashboard exactly as production does.
//
// Playwright polls `webServer.url` until the static shell answers, then runs
// the specs; SIGTERM shuts the server down.
import { spawn } from "node:child_process";
import { REPO_ROOT, STORE, TOKEN, PORT, resetStore } from "./store.mjs";

resetStore();

const bin = process.env.BB_SERVE_BIN ?? `${REPO_ROOT}/target/debug/brainbag`;
const child = spawn(bin, ["serve", "--port", String(PORT), "--store", STORE], {
  env: { ...process.env, BRAINBAG_SERVE_TOKEN: TOKEN, TZ: "UTC" },
  stdio: ["ignore", "inherit", "inherit"],
});

const shutdown = (signal) => {
  child.kill(signal);
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
child.on("exit", (code) => process.exit(code ?? 0));
