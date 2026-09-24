// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type {
  EventRepository,
  SaveResult,
  TimeWindow,
} from "./event-repository";
import { compareEvents, planBatch, validateBatch } from "./event-repository";
import type { LearningEvent } from "./learning-event";

const DEFAULT_DATABASE_NAME = "brainbag";
const STORE_NAME = "learning-events";
const OCCURRED_AT_INDEX = "byOccurredAt";

export interface IndexedDbRepositoryOptions {
  /** Defaults to the global `indexedDB` — injectable for tests. */
  factory?: IDBFactory;
  /** Database name; defaults to "brainbag". Unique names isolate test state. */
  databaseName?: string;
}

function openDatabase(
  factory: IDBFactory,
  databaseName: string,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE_NAME, {
        keyPath: "id",
      });
      store.createIndex(OCCURRED_AT_INDEX, "occurredAt");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ??
          new Error(`Failed to open IndexedDB database "${databaseName}"`),
      );
    request.onblocked = () =>
      reject(
        new Error(
          `IndexedDB database "${databaseName}" is blocked by another connection`,
        ),
      );
  });
}

function awaitRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

/**
 * Client-side store (v1). Persists across reloads behind the same
 * EventRepository semantics as the in-memory test double.
 */
export class IndexedDbEventRepository implements EventRepository {
  private readonly dbPromise: Promise<IDBDatabase>;

  constructor(options: IndexedDbRepositoryOptions = {}) {
    const factory = options.factory ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error("IndexedDB is not available in this environment");
    }
    this.dbPromise = openDatabase(
      factory,
      options.databaseName ?? DEFAULT_DATABASE_NAME,
    );
  }

  async save(events: LearningEvent[]): Promise<SaveResult> {
    // Validate the whole batch before touching the store — a bad batch
    // writes nothing.
    const validated = validateBatch(events);
    if (validated.length === 0) {
      return { imported: 0, skipped: 0 };
    }
    const db = await this.dbPromise;

    const existingIds = new Set<string>();
    {
      const tx = db.transaction(STORE_NAME, "readonly");
      const keys = await awaitRequest(tx.objectStore(STORE_NAME).getAllKeys());
      for (const key of keys) existingIds.add(String(key));
    }

    const { inserts, imported, skipped } = planBatch(existingIds, validated);
    if (inserts.length === 0) {
      return { imported: 0, skipped };
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const event of inserts) {
        store.put(event);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () =>
        reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });

    return { imported, skipped };
  }

  async list(window: TimeWindow): Promise<LearningEvent[]> {
    const db = await this.dbPromise;
    const tx = db.transaction(STORE_NAME, "readonly");
    const index = tx.objectStore(STORE_NAME).index(OCCURRED_AT_INDEX);
    // UTC ISO timestamps sort lexicographically, so a key range over the
    // index is a correct time filter. Half-open [from, to).
    const range = IDBKeyRange.bound(window.from, window.to, false, true);
    const events: LearningEvent[] = await awaitRequest(index.getAll(range));
    return events.sort(compareEvents);
  }

  async count(): Promise<number> {
    const db = await this.dbPromise;
    const tx = db.transaction(STORE_NAME, "readonly");
    return awaitRequest(tx.objectStore(STORE_NAME).count());
  }

  async delete(id: string): Promise<boolean> {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      let existed = false;
      const getKeyRequest = store.getKey(id);
      getKeyRequest.onsuccess = () => {
        existed = getKeyRequest.result !== undefined;
        if (existed) {
          store.delete(id);
        }
      };
      tx.oncomplete = () => resolve(existed);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
    });
  }

  async clear(): Promise<void> {
    const db = await this.dbPromise;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB clear failed"));
    });
  }
}
