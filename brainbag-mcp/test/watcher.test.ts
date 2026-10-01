// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreWatcher } from "../src/watcher.js";

const watchers: StoreWatcher[] = [];

afterEach(async () => {
  await Promise.all(watchers.splice(0).map((watcher) => watcher.close()));
});

async function tempStore(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-watch-"));
}

describe("StoreWatcher", () => {
  it("signals a debounced refresh when a note is added on a tmpdir store", async () => {
    const store = await tempStore();
    const onRefresh = vi.fn();
    const watcher = await StoreWatcher.start({
      storeDir: store,
      onRefresh,
      debounceMs: 50,
    });
    watchers.push(watcher);

    await writeFile(
      path.join(store, "note.md"),
      "---\ntitle: N\npermalink: n\n---\n\n- [context] fresh\n",
      "utf8",
    );
    await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1), {
      timeout: 5_000,
    });
  });

  it("coalesces a burst of writes into one refresh", async () => {
    const store = await tempStore();
    const onRefresh = vi.fn();
    const watcher = await StoreWatcher.start({
      storeDir: store,
      onRefresh,
      debounceMs: 200,
    });
    watchers.push(watcher);

    await writeFile(path.join(store, "one.md"), "1", "utf8");
    await writeFile(path.join(store, "two.md"), "2", "utf8");
    await writeFile(path.join(store, "one.md"), "3", "utf8");

    await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1), {
      timeout: 5_000,
    });
    // Give any second (un-coalesced) refresh room to arrive before asserting.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("ignores hidden segments and non-notes", async () => {
    const store = await tempStore();
    const onRefresh = vi.fn();
    const watcher = await StoreWatcher.start({
      storeDir: store,
      onRefresh,
      debounceMs: 50,
    });
    watchers.push(watcher);

    await writeFile(path.join(store, "scratch.txt"), "x", "utf8");
    await mkdir(path.join(store, ".obsidian"), { recursive: true });
    await writeFile(path.join(store, ".obsidian", "cfg.md"), "y", "utf8");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
