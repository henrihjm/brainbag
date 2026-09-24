import type { IncomingMessage } from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultError, type NoteDoc, type VaultStatus } from '../types/vault.js';
import type { NoteStore } from '../store/noteStore.js';
import type { SearchIndex, ScoredHit } from '../search/searchIndex.js';
import { readJsonBody } from './respond.js';

/**
 * Route handlers for the local vault API — the route contract
 * src/vault/HttpVaultClient.ts types on the client side. Any route not listed
 * here answers a typed 501, matching the dev server's posture.
 */

export interface RouteContext {
  req: IncomingMessage;
  url: URL;
}

export interface ApiDeps {
  store: NoteStore;
  searchIndex: SearchIndex;
}

export type RouteHandler = (
  deps: ApiDeps,
  ctx: RouteContext,
) => Promise<unknown>;

/** Route table key: `${method} ${pathname}`. */
export const ROUTES: Record<string, RouteHandler> = {
  'GET /api/vault/status': vaultStatus,
  'GET /api/notes': listNotes,
  'GET /api/note': readNote,
  'POST /api/note': writeNote,
  'DELETE /api/note': deleteNote,
  'GET /api/search': search,
};

async function vaultStatus({ store }: ApiDeps): Promise<VaultStatus> {
  const exists = await isDirectory(store.root);
  const noteCount = exists ? (await store.list()).length : 0;
  return {
    vaultPath: store.root,
    exists,
    noteCount,
    suggestedPath: path.join(os.homedir(), 'basic-memory'),
  };
}

async function listNotes({ store }: ApiDeps): Promise<unknown> {
  return await store.list();
}

async function readNote(
  { store }: ApiDeps,
  ctx: RouteContext,
): Promise<unknown> {
  return await store.read(pathParam(ctx.url));
}

async function writeNote(
  { store }: ApiDeps,
  ctx: RouteContext,
): Promise<unknown> {
  const doc = await noteDocFromBody(ctx.req);
  return await store.write(pathParam(ctx.url), doc);
}

async function deleteNote(
  { store }: ApiDeps,
  ctx: RouteContext,
): Promise<null> {
  await store.delete(pathParam(ctx.url));
  return null;
}

async function search(
  { searchIndex }: ApiDeps,
  ctx: RouteContext,
): Promise<ScoredHit[]> {
  const q = ctx.url.searchParams.get('q');
  if (q === null || q.trim() === '') {
    throw new VaultError('invalid_input', 'Missing "q" query parameter.');
  }
  return await searchIndex.search(q);
}

async function noteDocFromBody(req: IncomingMessage): Promise<NoteDoc> {
  const body = await readJsonBody(req);
  if (typeof body !== 'object' || body === null) {
    throw new VaultError(
      'invalid_input',
      'Request body must be a JSON object with "tags" and "body".',
    );
  }
  const source = body as Record<string, unknown>;
  const tags = source['tags'];
  const noteBody = source['body'];
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
    throw new VaultError('invalid_input', '"tags" must be a list of strings.');
  }
  if (typeof noteBody !== 'string') {
    throw new VaultError(
      'invalid_input',
      '"body" must be a string of Markdown.',
    );
  }
  return { tags: tags as string[], body: noteBody };
}

function pathParam(url: URL): string {
  const value = url.searchParams.get('path');
  if (value === null || value.trim() === '') {
    throw new VaultError('invalid_input', 'Missing "path" query parameter.');
  }
  return value;
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isDirectory();
  } catch {
    return false;
  }
}
