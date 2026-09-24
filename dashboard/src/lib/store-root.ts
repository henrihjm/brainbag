import os from "node:os";
import path from "node:path";
import { createStore, type MemoryStore } from "./store/store";

/**
 * Where the memory store lives.
 *
 * - `BASIC_MEMORY_DASHBOARD_FIXTURE=1` → the committed fixture store, so dev
 *   and tests run on any machine, no basic-memory install required.
 * - `BASIC_MEMORY_STORE_PATH` → a custom store root (~-paths expanded).
 * - otherwise → the default `~/basic-memory` the installer wires up.
 */
export function getStoreRoot(): string {
  if (process.env.BASIC_MEMORY_DASHBOARD_FIXTURE === "1") {
    return path.join(process.cwd(), "fixtures", "basic-memory");
  }
  const configured = process.env.BASIC_MEMORY_STORE_PATH;
  if (!configured || configured.trim() === "") {
    return path.join(os.homedir(), "basic-memory");
  }
  return configured.startsWith("~")
    ? path.join(os.homedir(), configured.slice(1))
    : path.resolve(configured);
}

/** Server-side store instance for route handlers. */
export function getStore(): MemoryStore {
  return createStore(getStoreRoot());
}
