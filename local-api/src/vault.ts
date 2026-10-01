// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { existsSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { domainFromUrl, relPathToPermalink } from "./domain.js";
import { parseFrontmatter } from "./yaml.js";

// Filesystem layer over the basic-memory vault. Writes are atomic (temp file
// + fsync + rename) so the watcher never sees a half-written note; reads
// build a lazily-refreshed mtime-keyed index used by dedupe, recall, and
// search.

export interface VaultNote {
  absPath: string;
  /** Vault-relative path with `/` separators, e.g. `web/local-first-software.md`. */
  relPath: string;
  permalink: string;
  title: string;
  createdIso: string;
  createdMs: number;
  tags: string[];
  /** Body without frontmatter. */
  body: string;
  sourceUrl?: string;
  sourceHash?: string;
  domain?: string;
  mtimeMs: number;
}

export interface VaultIndex {
  notes: VaultNote[];
  byPermalink: Map<string, VaultNote>;
  bySourceHash: Map<string, VaultNote>;
}

// Vault housekeeping directories (Obsidian metadata, git, editor state) that
// never contain notes.
const SKIP_DIRS = new Set([".git", ".obsidian", ".trash", ".brain", "node_modules"]);
const MAX_NOTE_BYTES = 2 * 1024 * 1024;

interface CacheEntry {
  mtimeMs: number;
  note: VaultNote | null;
}

export class Vault {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(readonly root: string) {}

  async exists(): Promise<boolean> {
    try {
      return (await fs.stat(this.root)).isDirectory();
    } catch {
      return false;
    }
  }

  webDir(): string {
    return path.join(this.root, "web");
  }

  async ensureWebDir(): Promise<void> {
    await fs.mkdir(this.webDir(), { recursive: true });
  }

  absPathFor(relPath: string): string {
    return path.join(this.root, ...relPath.split("/"));
  }

  /**
   * Atomic note write: temp file in the target directory, fsync, rename.
   * A reader (the watcher, a search scan) therefore only ever sees the
   * complete note or none at all.
   */
  async atomicWrite(relPath: string, content: string): Promise<void> {
    const abs = this.absPathFor(relPath);
    const dir = path.dirname(abs);
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(
      dir,
      `.${path.basename(abs)}.${process.pid}.${Date.now()}.tmp`,
    );
    const handle = await fs.open(tmp, "wx", 0o644);
    try {
      await handle.writeFile(content, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, abs);
    // Best-effort directory fsync so the rename itself is durable. Some
    // filesystems refuse opening directories; the file fsync above already
    // bounds the loss window.
    try {
      const dirHandle = await fs.open(dir, "r");
      try {
        await dirHandle.sync();
      } finally {
        await dirHandle.close();
      }
    } catch {
      // Directory fsync unsupported here — safe to continue.
    }
  }

  /** Full vault scan with an mtime cache; notes the user edits or deletes
   * externally are picked up on the next scan. */
  async scanIndex(): Promise<VaultIndex> {
    const files = await this.walk(this.root);
    const notes: VaultNote[] = [];
    for (const abs of files) {
      const stat = await fs.stat(abs);
      const cached = this.cache.get(abs);
      let note: VaultNote | null;
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.note) {
        note = cached.note;
      } else {
        note = await this.parseNote(abs, stat.mtimeMs);
        this.cache.set(abs, { mtimeMs: stat.mtimeMs, note });
      }
      if (note !== null) notes.push(note);
    }
    const alive = new Set(files);
    for (const key of this.cache.keys()) {
      if (!alive.has(key)) this.cache.delete(key);
    }
    return buildIndex(notes);
  }

  private async walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...(await this.walk(abs)));
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        out.push(abs);
      }
    }
    return out;
  }

  /**
   * Parse one note file. Unreadable or transiently-vanished files are omitted
   * from the scan (the user edits the vault concurrently); parse errors never
   * crash recall.
   */
  private async parseNote(abs: string, mtimeMs: number): Promise<VaultNote | null> {
    try {
      const raw = await fs.readFile(abs, "utf8");
      if (raw.length > MAX_NOTE_BYTES) return null;
      const relPath = path.relative(this.root, abs).split(path.sep).join("/");
      const parsed = parseFrontmatter(raw);
      const fm = parsed?.frontmatter ?? {};
      const body = parsed?.body ?? raw;
      const title =
        asString(fm["title"]) ?? deriveTitle(body, relPathToPermalink(relPath));
      const permalink = asString(fm["permalink"]) ?? relPathToPermalink(relPath);
      const createdRaw = asString(fm["created"]);
      const createdMs = createdRaw !== undefined ? Date.parse(createdRaw) : Number.NaN;
      const createdIso = Number.isFinite(createdMs)
        ? new Date(createdMs).toISOString()
        : new Date(mtimeMs).toISOString();
      const tags = Array.isArray(fm["tags"])
        ? fm["tags"].filter((t): t is string => typeof t === "string")
        : [];
      const sourceUrl = extractSourceUrl(body);
      return {
        absPath: abs,
        relPath,
        permalink,
        title,
        createdIso,
        createdMs: Number.isFinite(createdMs) ? createdMs : mtimeMs,
        tags,
        body,
        sourceUrl,
        sourceHash: asString(fm["source-hash"]),
        domain: sourceUrl !== undefined ? domainFromUrl(sourceUrl) : undefined,
        mtimeMs,
      };
    } catch {
      return null;
    }
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function deriveTitle(body: string, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(body);
  if (heading !== null && heading[1] !== undefined) return heading[1].trim();
  return fallback;
}

const PROVENANCE_URL_RE = /\]\(<([^>]+)>\)/;
const GENERIC_LINK_URL_RE = /\]\((https?:\/\/[^)\s]+)\)/;

/**
 * The source URL of a brainbag capture, read from the provenance line
 * (`> Saved from [title](<url>) on date`). Hand-authored notes without one
 * simply have no source metadata.
 */
export function extractSourceUrl(body: string): string | undefined {
  for (const line of body.split("\n")) {
    if (!line.startsWith(">")) continue;
    return (
      PROVENANCE_URL_RE.exec(line)?.[1] ??
      GENERIC_LINK_URL_RE.exec(line)?.[1] ??
      undefined
    );
  }
  return undefined;
}

function buildIndex(notes: VaultNote[]): VaultIndex {
  // Sorted input order plus "first wins" keeps index selection deterministic
  // even when hand-edited duplicates exist in the vault.
  const sorted = notes.sort(
    (a, b) => a.relPath.localeCompare(b.relPath) || a.permalink.localeCompare(b.permalink),
  );
  const byPermalink = new Map<string, VaultNote>();
  const bySourceHash = new Map<string, VaultNote>();
  for (const note of sorted) {
    if (!byPermalink.has(note.permalink)) byPermalink.set(note.permalink, note);
    if (note.sourceHash !== undefined && !bySourceHash.has(note.sourceHash)) {
      bySourceHash.set(note.sourceHash, note);
    }
  }
  return { notes: sorted, byPermalink, bySourceHash };
}

/**
 * Whether a permalink's file already exists on disk — used by capture to
 * double-check collisions against the live filesystem, not just the index.
 */
export function permalinkExists(vault: Vault, permalink: string): boolean {
  return existsSync(vault.absPathFor(`${permalink}.md`));
}
