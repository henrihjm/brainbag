import fs from "node:fs/promises";
import path from "node:path";
import { getStoreRoot } from "@/lib/store-root";

/**
 * Cheap store-presence probe for screen state routing, deliberately separate
 * from `health()`: that runs a `basic-memory status` subprocess (2s timeout)
 * which no browse screen should pay. Only the Overview shows sync status.
 */
export interface StorePresence {
  /** Store root directory exists. */
  exists: boolean;
  /** Number of .md files under the root (hidden dirs ignored). */
  noteCount: number;
}

export async function probeStorePresence(): Promise<StorePresence> {
  const root = getStoreRoot();
  return { exists: await directoryExists(root), noteCount: await countMarkdownFiles(root) };
}

async function directoryExists(root: string): Promise<boolean> {
  try {
    return (await fs.stat(root)).isDirectory();
  } catch {
    return false;
  }
}

async function countMarkdownFiles(root: string): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(root, entry.name);
    if (entry.isDirectory()) count += await countMarkdownFiles(abs);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) count += 1;
  }
  return count;
}
