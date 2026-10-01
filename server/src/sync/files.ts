// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { and, asc, desc, eq, gt } from 'drizzle-orm';

import type { Db } from '../db';
import { syncFiles } from '../db/schema';
import { normalizeStorePath } from './paths';
import type { ManifestResult, SyncFile, WriteOutcome } from './types';

/**
 * Versioned file store for hosted sync — spec (art_bnlQPtx5).
 *
 * SQLite holds the versioned metadata (one row per write, per-user scoped);
 * file bodies are plain Markdown files on disk under the operator's data
 * directory, content-addressed by sha256 — inspectable with `ls`, no opaque
 * blob store. Every version's body survives until purged, so
 * `read(path, version)` can serve history.
 *
 * The guarded write (PUT content, DELETE tombstone) is one serialized SQLite
 * transaction: the version check and the metadata insert cannot interleave,
 * so the loser of a concurrent race gets 409 and the stored copy is never
 * touched. Bodies are written before the transaction opens; a
 * content-addressed write is idempotent, so an orphan blob left by a 409
 * loser is harmless and is reused by the eventual winner.
 */
export interface FileStore {
  /** Latest metadata for a path, or null when the path has no rows. */
  head(userId: string, rawPath: string): Promise<SyncFile | null>;
  /**
   * Guarded write. `expectedVersion` is the caller's If-Match: the current
   * version for an update, 0 for a create. `deleted: true` tombstones the
   * path instead of writing content. 201 create / 200 update / 404 nothing
   * to delete / 409 stale — never overwrites.
   */
  put(
    userId: string,
    rawPath: string,
    body: string,
    opts: { expectedVersion: number; deleted?: boolean },
  ): Promise<WriteOutcome>;
  /** Body and metadata at a version (default: latest). Tombstoned paths read as null. */
  read(
    userId: string,
    rawPath: string,
    version?: number,
  ): Promise<{ content: string; file: SyncFile } | null>;
  /** Every change with `seq` above the caller's cursor, oldest first. */
  manifest(userId: string, since: number): Promise<ManifestResult>;
}

function toSyncFile(row: typeof syncFiles.$inferSelect): SyncFile {
  return {
    path: row.path,
    hash: row.hash,
    version: row.version,
    deleted: row.deleted,
    modifiedAt: row.modifiedAt,
  };
}

function blobPath(dataDir: string, userId: string, hash: string): string {
  return join(dataDir, 'users', userId, 'blobs', hash);
}

async function writeBlob(
  dataDir: string,
  userId: string,
  body: string,
): Promise<string> {
  const hash = createHash('sha256').update(body, 'utf8').digest('hex');
  const path = blobPath(dataDir, userId, hash);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, 'utf8');
  return hash;
}

export function createFileStore(db: Db, dataDir: string): FileStore {
  async function latestRow(
    userId: string,
    path: string,
  ): Promise<typeof syncFiles.$inferSelect | undefined> {
    const [row] = await db
      .select()
      .from(syncFiles)
      .where(and(eq(syncFiles.userId, userId), eq(syncFiles.path, path)))
      .orderBy(desc(syncFiles.version))
      .limit(1);
    return row;
  }

  return {
    async head(userId, rawPath) {
      const path = normalizeStorePath(rawPath);
      const row = await latestRow(userId, path);
      return row ? toSyncFile(row) : null;
    },

    async put(userId, rawPath, body, opts) {
      const path = normalizeStorePath(rawPath);
      const { expectedVersion } = opts;
      if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
        throw new TypeError(
          'expectedVersion must be a non-negative integer (If-Match)',
        );
      }

      const deleted = opts.deleted ?? false;
      // Blob first, metadata second: a content-addressed write is idempotent,
      // so a transaction that later 409s leaves at most a reusable orphan.
      const hash = deleted ? null : await writeBlob(dataDir, userId, body);

      return db.transaction((tx) => {
        const [current] = tx
          .select()
          .from(syncFiles)
          .where(and(eq(syncFiles.userId, userId), eq(syncFiles.path, path)))
          .orderBy(desc(syncFiles.version))
          .limit(1)
          .all();

        if (deleted && !current) {
          return { status: 404 } as const; // nothing to tombstone
        }
        const stale = current
          ? current.version !== expectedVersion
          : expectedVersion !== 0;
        if (stale) {
          return {
            status: 409,
            current: current ? toSyncFile(current) : null,
          } as const;
        }

        const [maxSeq] = tx
          .select({ seq: syncFiles.seq })
          .from(syncFiles)
          .where(eq(syncFiles.userId, userId))
          .orderBy(desc(syncFiles.seq))
          .limit(1)
          .all();

        const [row] = tx
          .insert(syncFiles)
          .values({
            id: randomUUID(),
            userId,
            path,
            hash,
            version: current ? current.version + 1 : 1,
            seq: (maxSeq?.seq ?? 0) + 1,
            deleted,
            modifiedAt: new Date(),
          })
          .returning()
          .all();

        return {
          status: current ? 200 : 201,
          file: toSyncFile(row),
        } as const;
      });
    },

    async read(userId, rawPath, version) {
      const path = normalizeStorePath(rawPath);
      const row =
        version === undefined
          ? await latestRow(userId, path)
          : await db
              .select()
              .from(syncFiles)
              .where(
                and(
                  eq(syncFiles.userId, userId),
                  eq(syncFiles.path, path),
                  eq(syncFiles.version, version),
                ),
              )
              .limit(1)
              .then((rows) => rows[0]);
      if (!row || row.deleted || row.hash === null) return null;

      const content = await readFile(
        blobPath(dataDir, userId, row.hash),
        'utf8',
      );
      return { content, file: toSyncFile(row) };
    },

    async manifest(userId, since) {
      const rows = await db
        .select()
        .from(syncFiles)
        .where(and(eq(syncFiles.userId, userId), gt(syncFiles.seq, since)))
        .orderBy(asc(syncFiles.seq));
      return {
        files: rows.map(toSyncFile),
        cursor: rows.length > 0 ? rows[rows.length - 1].seq : since,
      };
    },
  };
}
