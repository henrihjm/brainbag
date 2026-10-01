// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { users } from '../db/schema';
import type { Db } from '../db';
import { createTestDb } from '../db/test-db';
import { codeRepo } from './codes';
import { deviceRepo } from './devices';
import { createFileStore } from './files';

const sha256 = (body: string) =>
  createHash('sha256').update(body, 'utf8').digest('hex');

describe('file store', () => {
  let db: Db;
  let dataDir: string;

  beforeEach(() => {
    db = createTestDb();
    dataDir = mkdtempSync(join(tmpdir(), 'brainbag-sync-'));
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

  it('creates a file: 201, version 1, hash is the sha256 of the body', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    const outcome = await store.put(
      alice.id,
      'notes/icebergs.md',
      '# Icebergs',
      { expectedVersion: 0 },
    );

    expect(outcome.status).toBe(201);
    if (outcome.status !== 201) return;
    expect(outcome.file.version).toBe(1);
    expect(outcome.file.deleted).toBe(false);
    expect(outcome.file.hash).toBe(sha256('# Icebergs'));

    const read = await store.read(alice.id, 'notes/icebergs.md');
    expect(read?.content).toBe('# Icebergs');
  });

  it('updates a file: 200, version 2, and the previous version still reads back', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/x.md', 'one', { expectedVersion: 0 });

    const outcome = await store.put(alice.id, 'notes/x.md', 'two', {
      expectedVersion: 1,
    });

    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.file.version).toBe(2);

    expect((await store.read(alice.id, 'notes/x.md'))?.content).toBe('two');
    const history = await store.read(alice.id, 'notes/x.md', 1);
    expect(history?.content).toBe('one');
    expect(history?.file.version).toBe(1);
  });

  it('refuses a stale If-Match with 409 and leaves the stored copy byte-identical', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/x.md', 'stored body', {
      expectedVersion: 0,
    });

    const outcome = await store.put(alice.id, 'notes/x.md', 'hostile body', {
      expectedVersion: 0,
    });

    expect(outcome).toEqual({
      status: 409,
      current: expect.objectContaining({ version: 1 }),
    });
    expect((await store.read(alice.id, 'notes/x.md'))?.content).toBe(
      'stored body',
    );

    // And on disk: the winner's bytes, never the loser's.
    const blob = join(
      dataDir,
      'users',
      alice.id,
      'blobs',
      sha256('stored body'),
    );
    expect(readFileSync(blob, 'utf8')).toBe('stored body');
  });

  it('requires expectedVersion 0 to create; a wrong expectation gets 409 with no current', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    const outcome = await store.put(alice.id, 'notes/new.md', 'x', {
      expectedVersion: 5,
    });

    expect(outcome).toEqual({ status: 409, current: null });
    expect(await store.head(alice.id, 'notes/new.md')).toBeNull();
  });

  it('writes bodies as plain content-addressed files on disk', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    await store.put(alice.id, 'notes/plain.md', 'plain markdown body', {
      expectedVersion: 0,
    });

    const blob = join(
      dataDir,
      'users',
      alice.id,
      'blobs',
      sha256('plain markdown body'),
    );
    // The server holds plain files — inspectable with ls, no opaque blob store.
    expect(readFileSync(blob, 'utf8')).toBe('plain markdown body');
  });

  it('tombstones a path under the If-Match guard; reads return null; history survives', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/gone.md', 'body', { expectedVersion: 0 });

    const outcome = await store.put(alice.id, 'notes/gone.md', '', {
      expectedVersion: 1,
      deleted: true,
    });

    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.file.deleted).toBe(true);
    expect(outcome.file.hash).toBeNull();
    expect(outcome.file.version).toBe(2);

    expect(await store.read(alice.id, 'notes/gone.md')).toBeNull();
    // Older versions stay readable until purge.
    expect((await store.read(alice.id, 'notes/gone.md', 1))?.content).toBe(
      'body',
    );
  });

  it('deleting a path that never existed gets 404', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    const outcome = await store.put(alice.id, 'notes/never.md', '', {
      expectedVersion: 0,
      deleted: true,
    });

    expect(outcome).toEqual({ status: 404 });
  });

  it('a stale tombstone gets 409 and the file survives', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/keep.md', 'body', { expectedVersion: 0 });

    const outcome = await store.put(alice.id, 'notes/keep.md', '', {
      expectedVersion: 0,
      deleted: true,
    });

    expect(outcome).toEqual({
      status: 409,
      current: expect.objectContaining({ version: 1 }),
    });
    expect((await store.read(alice.id, 'notes/keep.md'))?.content).toBe('body');
  });

  it('a re-create over a tombstone continues the version sequence and never reuses versions', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/revived.md', 'first', {
      expectedVersion: 0,
    });
    await store.put(alice.id, 'notes/revived.md', '', {
      expectedVersion: 1,
      deleted: true,
    });

    // A client that has not seen the tombstone (expectedVersion 0) loses.
    const blind = await store.put(alice.id, 'notes/revived.md', 'again', {
      expectedVersion: 0,
    });
    expect(blind.status).toBe(409);

    // A client that has seen it replaces the tombstone.
    const outcome = await store.put(alice.id, 'notes/revived.md', 'again', {
      expectedVersion: 2,
    });
    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.file.version).toBe(3);
    expect(outcome.file.deleted).toBe(false);
    expect((await store.read(alice.id, 'notes/revived.md'))?.content).toBe(
      'again',
    );
  });

  it('manifest returns every change since the cursor, oldest first, and is empty when clean', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'a.md', '1', { expectedVersion: 0 });
    await store.put(alice.id, 'b.md', '2', { expectedVersion: 0 });
    await store.put(alice.id, 'a.md', '1b', { expectedVersion: 1 });

    const full = await store.manifest(alice.id, 0);
    expect(full.files.map((f) => f.path)).toEqual(['a.md', 'b.md', 'a.md']);
    expect(full.cursor).toBe(3);

    // Incremental: since the cursor, nothing new; the cursor holds.
    const clean = await store.manifest(alice.id, 3);
    expect(clean.files).toEqual([]);
    expect(clean.cursor).toBe(3);

    // Partial: only rows after the given seq.
    await store.put(alice.id, 'c.md', '3', { expectedVersion: 0 });
    const partial = await store.manifest(alice.id, 3);
    expect(partial.files.map((f) => f.path)).toEqual(['c.md']);
    expect(partial.cursor).toBe(4);
  });

  it('manifest includes tombstones so a fresh client learns of the deletion', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);
    await store.put(alice.id, 'notes/doomed.md', 'body', {
      expectedVersion: 0,
    });
    await store.put(alice.id, 'notes/doomed.md', '', {
      expectedVersion: 1,
      deleted: true,
    });

    const manifest = await store.manifest(alice.id, 0);
    const tombstone = manifest.files.at(-1);
    expect(tombstone).toMatchObject({
      path: 'notes/doomed.md',
      version: 2,
      deleted: true,
      hash: null,
    });
  });

  it('rejects traversal through every path-taking entry point', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const store = createFileStore(db, dataDir);

    await expect(
      store.put(alice.id, '../escape.md', 'x', { expectedVersion: 0 }),
    ).rejects.toThrowError(/Invalid store path/);
    await expect(store.head(alice.id, '../escape.md')).rejects.toThrowError(
      /Invalid store path/,
    );
    await expect(
      store.read(alice.id, 'a/../../etc/passwd'),
    ).rejects.toThrowError(/Invalid store path/);
    await expect(
      store.put(alice.id, '/etc/passwd', 'x', { expectedVersion: 0 }),
    ).rejects.toThrowError(/Invalid store path/);
    await expect(store.read(alice.id, 'notes\\x.md')).rejects.toThrowError(
      /Invalid store path/,
    );
  });
});

describe('device registry', () => {
  let db: Db;

  beforeEach(() => {
    db = createTestDb();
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

  it('mints, lists, and resolves devices by token hash — plaintext never stored', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const tokenHash = sha256('bgs_secret-plaintext-token');

    const minted = await deviceRepo.create(db, {
      userId: alice.id,
      name: 'studio Mac',
      tokenHash,
    });

    expect(minted.name).toBe('studio Mac');
    expect(JSON.stringify(minted)).not.toContain('bgs_secret');

    const listed = await deviceRepo.list(db, alice.id);
    expect(listed.map((d) => d.id)).toEqual([minted.id]);

    expect((await deviceRepo.findByTokenHash(db, tokenHash))?.id).toBe(
      minted.id,
    );
    expect(
      await deviceRepo.findByTokenHash(db, sha256('bgs_other')),
    ).toBeNull();
  });

  it('touch updates last_seen_at', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const device = await deviceRepo.create(db, {
      userId: alice.id,
      name: 'studio Mac',
      tokenHash: sha256('bgs_t'),
    });

    expect(device.lastSeenAt).toBeNull();
    await deviceRepo.touch(db, device.id);
    const seen = await deviceRepo.findByTokenHash(db, sha256('bgs_t'));
    expect(seen?.lastSeenAt).not.toBeNull();
  });

  it('revocation takes effect immediately: the token no longer resolves', async () => {
    const alice = insertUser('u-1', 'alice@example.com');
    const tokenHash = sha256('bgs_revoke-me');
    const device = await deviceRepo.create(db, {
      userId: alice.id,
      name: 'studio Mac',
      tokenHash,
    });

    expect(await deviceRepo.revoke(db, alice.id, device.id)).toBe(true);
    expect(await deviceRepo.findByTokenHash(db, tokenHash)).toBeNull();
    // Already revoked — revoking again is a no-op, not an error.
    expect(await deviceRepo.revoke(db, alice.id, device.id)).toBe(false);
  });
});

describe('one-time codes', () => {
  let db: Db;

  beforeEach(() => {
    db = createTestDb();
  });

  it('consumes a code exactly once; reuse gets null', async () => {
    const codeHash = sha256('123456');
    await codeRepo.issue(db, {
      email: 'alice@example.com',
      codeHash,
      requestIp: '203.0.113.7',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    const consumed = await codeRepo.consume(db, codeHash);
    expect(consumed?.consumedAt).not.toBeNull();

    expect(await codeRepo.consume(db, codeHash)).toBeNull();
  });

  it('an expired code consumes to null', async () => {
    const codeHash = sha256('123456');
    await codeRepo.issue(db, {
      email: 'alice@example.com',
      codeHash,
      expiresAt: new Date(Date.now() - 1000),
    });

    expect(await codeRepo.consume(db, codeHash)).toBeNull();
  });

  it('an unknown code consumes to null', async () => {
    expect(await codeRepo.consume(db, sha256('nope'))).toBeNull();
  });

  it('counts recent issues per email and per IP for the rate-limit probes', async () => {
    const before = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 15 * 60 * 1000);

    await codeRepo.issue(db, {
      email: 'alice@example.com',
      codeHash: sha256('c1'),
      requestIp: '203.0.113.7',
      expiresAt: future,
    });
    await codeRepo.issue(db, {
      email: 'alice@example.com',
      codeHash: sha256('c2'),
      requestIp: '203.0.113.7',
      expiresAt: future,
    });
    await codeRepo.issue(db, {
      email: 'bob@example.com',
      codeHash: sha256('c3'),
      requestIp: '203.0.113.9',
      expiresAt: future,
    });

    expect(
      await codeRepo.countRecentByEmail(db, 'alice@example.com', before),
    ).toBe(2);
    expect(
      await codeRepo.countRecentByEmail(db, 'bob@example.com', before),
    ).toBe(1);
    expect(await codeRepo.countRecentByIp(db, '203.0.113.7', before)).toBe(2);
    expect(await codeRepo.countRecentByIp(db, '203.0.113.9', before)).toBe(1);

    // Strictly-newer boundary: nothing issued after `after`.
    const after = new Date(Date.now() + 1000);
    expect(
      await codeRepo.countRecentByEmail(db, 'alice@example.com', after),
    ).toBe(0);
    expect(await codeRepo.countRecentByIp(db, '203.0.113.7', after)).toBe(0);
  });
});
