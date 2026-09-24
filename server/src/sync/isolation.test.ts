// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { users } from '../db/schema';
import type { Db } from '../db';
import { createTestDb } from '../db/test-db';
import { deviceRepo } from './devices';
import { createFileStore } from './files';
import { InvalidPathError, normalizeStorePath } from './paths';

/**
 * The spec's explicit isolation tests (art_bnlQPtx5): user A's device token
 * can neither read nor write user B's paths, and path traversal is rejected
 * at the data-access layer.
 *
 * Tokens are simulated exactly as the route layer will do it: resolve the
 * `bgs_` token to a device, then use ONLY `device.userId` downstream — the
 * user id, not the token, scopes every store call.
 */
describe('per-user isolation', () => {
  let db: Db;
  let dataDir: string;

  beforeEach(() => {
    db = createTestDb();
    dataDir = mkdtempSync(join(tmpdir(), 'brainbag-isolation-'));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  function insertUser(id: string, email: string) {
    return db
      .insert(users)
      .values({
        id,
        email,
        passwordHash: 'argon2id$m=65536,t=3,p=4$test$hash',
        createdAt: new Date(),
      })
      .returning()
      .get();
  }

  function sha256(body: string) {
    return createHash('sha256').update(body, 'utf8').digest('hex');
  }

  /** Resolve a token to its user id the way requireDevice will. */
  async function userIdForToken(token: string): Promise<string> {
    const device = await deviceRepo.findByTokenHash(db, sha256(token));
    if (!device) throw new Error('device not found — token must resolve');
    return device.userId;
  }

  it("A's token reads nothing from B's store, and identically named paths return each owner's bytes", async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const bob = insertUser('u-bob', 'bob@example.com');
    const aliceToken = 'bgs_alice-studio';
    const bobToken = 'bgs_bob-studio';
    await deviceRepo.create(db, {
      userId: alice.id,
      name: 'a',
      tokenHash: sha256(aliceToken),
    });
    await deviceRepo.create(db, {
      userId: bob.id,
      name: 'b',
      tokenHash: sha256(bobToken),
    });

    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/shared.md', 'alice bytes', {
      expectedVersion: 0,
    });
    await store.put(bob.id, 'notes/shared.md', 'bob bytes', {
      expectedVersion: 0,
    });
    await store.put(bob.id, 'notes/bobs-secret.md', 'bob only', {
      expectedVersion: 0,
    });

    const aliceId = await userIdForToken(aliceToken);

    // B-only path: unreadable, unheadable, invisible.
    expect(await store.read(aliceId, 'notes/bobs-secret.md')).toBeNull();
    expect(await store.head(aliceId, 'notes/bobs-secret.md')).toBeNull();

    // Shared path name: A gets A's bytes, never B's.
    const shared = await store.read(aliceId, 'notes/shared.md');
    expect(shared?.content).toBe('alice bytes');
    expect(shared?.file.hash).toBe(sha256('alice bytes'));
  });

  it("A's token cannot write B's paths — the write lands in A's scope and B's file stays byte-identical", async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const bob = insertUser('u-bob', 'bob@example.com');
    const bobToken = 'bgs_bob-studio';
    await deviceRepo.create(db, {
      userId: bob.id,
      name: 'b',
      tokenHash: sha256(bobToken),
    });

    const store = createFileStore(db, dataDir);
    await store.put(bob.id, 'notes/bobs-secret.md', 'bob v1 body', {
      expectedVersion: 0,
    });

    // A "writes B's path": with A's scope, this can only touch A's namespace.
    const outcome = await store.put(
      alice.id,
      'notes/bobs-secret.md',
      'alice overwrite attempt',
      { expectedVersion: 0 },
    );

    expect(outcome.status).toBe(201); // created — in ALICE's namespace
    if (outcome.status !== 201) return;
    expect(outcome.file.version).toBe(1);

    const bobId = await userIdForToken(bobToken);
    const bobsFile = await store.read(bobId, 'notes/bobs-secret.md');
    expect(bobsFile?.content).toBe('bob v1 body'); // byte-identical, untouched
    expect(bobsFile?.file.version).toBe(1);

    // The write is real, but only inside A's own scope.
    expect((await store.read(alice.id, 'notes/bobs-secret.md'))?.content).toBe(
      'alice overwrite attempt',
    );
  });

  it("A's manifest never lists B's paths", async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const bob = insertUser('u-bob', 'bob@example.com');
    const aliceToken = 'bgs_alice-studio';
    await deviceRepo.create(db, {
      userId: alice.id,
      name: 'a',
      tokenHash: sha256(aliceToken),
    });

    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/alice-note.md', 'a', {
      expectedVersion: 0,
    });
    await store.put(bob.id, 'notes/shared.md', 'b-shared', {
      expectedVersion: 0,
    });
    await store.put(bob.id, 'notes/bobs-secret.md', 'b-secret', {
      expectedVersion: 0,
    });

    const aliceId = await userIdForToken(aliceToken);
    const manifest = await store.manifest(aliceId, 0);

    expect(manifest.files.map((f) => f.path)).toEqual(['notes/alice-note.md']);
  });

  it("A cannot revoke B's device; B's token keeps working", async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const bob = insertUser('u-bob', 'bob@example.com');
    const bobToken = 'bgs_bob-studio';
    const bobDevice = await deviceRepo.create(db, {
      userId: bob.id,
      name: 'bob device',
      tokenHash: sha256(bobToken),
    });

    // A tries to revoke B's device by id — scoped update, so: not revoked.
    expect(await deviceRepo.revoke(db, alice.id, bobDevice.id)).toBe(false);

    const resolved = await deviceRepo.findByTokenHash(db, sha256(bobToken));
    expect(resolved?.id).toBe(bobDevice.id); // still live
    expect(resolved?.revokedAt).toBeNull();
  });

  it("A tombstoning a shared path leaves B's copy intact", async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const bob = insertUser('u-bob', 'bob@example.com');
    const bobToken = 'bgs_bob-studio';
    await deviceRepo.create(db, {
      userId: bob.id,
      name: 'b',
      tokenHash: sha256(bobToken),
    });

    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/shared.md', 'alice body', {
      expectedVersion: 0,
    });
    await store.put(bob.id, 'notes/shared.md', 'bob body', {
      expectedVersion: 0,
    });

    const tombstone = await store.put(alice.id, 'notes/shared.md', '', {
      expectedVersion: 1,
      deleted: true,
    });
    expect(tombstone.status).toBe(200);

    // B still has the file; B's manifest never saw A's tombstone.
    const bobId = await userIdForToken(bobToken);
    expect((await store.read(bobId, 'notes/shared.md'))?.content).toBe(
      'bob body',
    );
    const bobManifest = await store.manifest(bobId, 0);
    expect(bobManifest.files.every((f) => !f.deleted)).toBe(true);
    expect(bobManifest.files).toHaveLength(1);
  });

  it('rejects hostile paths at the layer, before any user scope is consulted', async () => {
    const alice = insertUser('u-alice', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    for (const hostile of [
      '../escape.md',
      'notes/../../../etc/passwd',
      '/etc/shadow',
      'notes\\..\\escape.md',
    ]) {
      expect(() => normalizeStorePath(hostile)).toThrowError(InvalidPathError);
      await expect(
        store.put(alice.id, hostile, 'x', { expectedVersion: 0 }),
      ).rejects.toThrowError(InvalidPathError);
      await expect(store.read(alice.id, hostile)).rejects.toThrowError(
        InvalidPathError,
      );
      await expect(store.head(alice.id, hostile)).rejects.toThrowError(
        InvalidPathError,
      );
    }

    // Nothing was created by any rejected attempt.
    expect(await store.manifest(alice.id, 0)).toEqual({ files: [], cursor: 0 });
  });
});
