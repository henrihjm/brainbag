// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { watch, type FSWatcher } from "chokidar";
import path from "node:path";

/**
 * Store watcher init for index refresh.
 *
 * The initial index build is a plain scan (`listNotes`); the watcher's job is
 * everything *after* boot: coalesce file events into one debounced refresh
 * signal so the index rescans once, however many writes a burst contains.
 * chokidar's `awaitWriteFinish` holds events until file sizes stop changing,
 * so editor-style partial writes never reach the index half-rendered.
 */

export interface StoreWatcherOptions {
  storeDir: string;
  /** Called (debounced) when visible store notes changed: rescan the index. */
  onRefresh: () => void;
  /** Coalescing window; default 150ms. */
  debounceMs?: number;
  /** Errors escaping `onRefresh` land here; default logs to stderr. */
  onError?: (error: unknown) => void;
}

export class StoreWatcher {
  private constructor(private readonly watcher: FSWatcher) {}

  /**
   * Start watching `storeDir` and resolve once the initial scan is complete.
   * The initial scan emits no refresh — boot reads the store directly; only
   * subsequent changes are signalled.
   */
  static async start(options: StoreWatcherOptions): Promise<StoreWatcher> {
    const {
      storeDir,
      onRefresh,
      debounceMs = 150,
      onError = (error) => {
        console.error(`brainbag-mcp: store refresh failed: ${String(error)}`);
      },
    } = options;

    let timer: NodeJS.Timeout | undefined;
    const schedule = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = undefined;
        try {
          onRefresh();
        } catch (error) {
          onError(error);
        }
      }, debounceMs);
      // Do not hold the process open just for a pending refresh.
      timer.unref();
    };

    const isNote = (filePath: string): boolean => {
      const relative = path.relative(storeDir, filePath);
      if (relative.startsWith("..")) {
        return false;
      }
      const segments = relative.split(path.sep);
      return (
        !segments.some((segment) => segment.startsWith(".")) &&
        filePath.toLowerCase().endsWith(".md")
      );
    };

    const watcher = watch(storeDir, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 25 },
    });

    watcher.on("add", (filePath) => {
      if (isNote(filePath)) {
        schedule();
      }
    });
    watcher.on("change", (filePath) => {
      if (isNote(filePath)) {
        schedule();
      }
    });
    watcher.on("unlink", (filePath) => {
      if (isNote(filePath)) {
        schedule();
      }
    });

    await new Promise<void>((resolve, reject) => {
      watcher.once("ready", () => resolve());
      watcher.once("error", (error) => reject(error));
    });
    return new StoreWatcher(watcher);
  }

  /** Stop watching and release the underlying resources. */
  async close(): Promise<void> {
    await this.watcher.close();
  }
}
