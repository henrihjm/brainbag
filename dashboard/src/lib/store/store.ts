import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { StoreError } from "./errors";
import { knownFieldsEqual, parseFrontmatter, splitFrontmatter } from "./frontmatter";
import { parseBody, renderBody, type ParsedBody } from "./body";
import { serializeEntityFile } from "./serialize";
import { resolveInsideStore } from "./paths";
import type {
  Entity,
  EntityInput,
  Fingerprint,
  GraphData,
  GraphEdge,
  GraphNode,
  HealthReport,
  ListOptions,
  Relation,
  SearchResult,
  SyncStatus,
} from "./types";

const execFileAsync = promisify(execFile);

/** The one seam every screen uses. Pure filesystem — no React, no SQLite. */
export interface MemoryStore {
  list(opts?: ListOptions): Promise<Entity[]>;
  read(path: string): Promise<Entity>;
  search(q: string, opts?: Omit<ListOptions, "sortBy" | "sortDir"> & { limit?: number }): Promise<SearchResult[]>;
  create(input: EntityInput, folder?: string): Promise<{ path: string }>;
  /** Writes only when the fingerprint still matches; CONFLICT error instead of a silent overwrite. */
  update(path: string, input: EntityInput, ifUnchangedSince: Fingerprint): Promise<Entity>;
  /** Save for the raw source editor (used for files the structured parser rejected). */
  writeRaw(path: string, raw: string, ifUnchangedSince: Fingerprint): Promise<Entity>;
  /** UI confirms first; git history in the store folder is the recovery path. */
  delete(path: string): Promise<void>;
  backlinks(path: string): Promise<Relation[]>;
  graph(): Promise<GraphData>;
  health(): Promise<HealthReport>;
}

interface ScannedFile {
  /** Store-relative, forward slashes: "projects/pt-dashboard.md". */
  path: string;
  abs: string;
  raw: string;
  fingerprint: Fingerprint;
  /** null when the file has no frontmatter or failed to parse. */
  frontmatterRaw: string | null;
  frontmatter: ReturnType<typeof parseFrontmatter> | null;
  body: ParsedBody | null;
  parseError: string | null;
  updatedAt: string;
}

interface ResolutionIndex {
  byPermalink: Map<string, string>;
  byTitle: Map<string, string>;
}

const MD_SUFFIX = /\.md$/i;

function storeRelative(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

async function walkMarkdownFiles(root: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const found: string[] = [];
  for (const entry of entries) {
    // Hidden directories (e.g. .obsidian) are not part of the store.
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(root, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await walkMarkdownFiles(abs)));
    } else if (entry.isFile() && MD_SUFFIX.test(entry.name)) {
      found.push(abs);
    }
  }
  return found.sort();
}

async function scanStore(root: string): Promise<ScannedFile[]> {
  const files = await walkMarkdownFiles(root);
  return Promise.all(
    files.map(async (abs): Promise<ScannedFile> => {
      const [raw, stat] = await Promise.all([fs.readFile(abs, "utf8"), fs.stat(abs)]);
      const file: ScannedFile = {
        path: storeRelative(root, abs),
        abs,
        raw,
        fingerprint: { mtimeMs: stat.mtimeMs, size: stat.size },
        frontmatterRaw: null,
        frontmatter: null,
        body: null,
        parseError: null,
        updatedAt: stat.mtime.toISOString(),
      };
      try {
        const split = splitFrontmatter(raw);
        file.frontmatterRaw = split.frontmatterRaw;
        file.frontmatter = split.frontmatterRaw !== null ? parseFrontmatter(split.frontmatterRaw) : null;
        file.body = parseBody(split.body);
      } catch (e) {
        // Malformed files are data, not crashes: flagged here, surfaced in Health.
        file.parseError = e instanceof Error ? e.message : String(e);
      }
      return file;
    }),
  );
}

function filenameTitle(relPath: string): string {
  const base = relPath.split("/").pop() ?? relPath;
  return base.replace(MD_SUFFIX, "");
}

function folderOf(relPath: string): string {
  return relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
}

function buildIndex(files: ScannedFile[]): ResolutionIndex {
  const byPermalink = new Map<string, string>();
  const byTitle = new Map<string, string>();
  for (const file of files) {
    if (!file.frontmatter) continue;
    const permalink = file.frontmatter.permalink;
    if (permalink !== null && !byPermalink.has(permalink)) {
      byPermalink.set(permalink, file.path);
    }
    const title = file.frontmatter.title ?? filenameTitle(file.path);
    const lower = title.toLowerCase();
    if (!byTitle.has(lower)) byTitle.set(lower, file.path);
  }
  return { byPermalink, byTitle };
}

/** Resolve a wikilink target ("Page" or "Page|alias") to a store-relative path, or null when dangling. */
function resolveLink(index: ResolutionIndex, target: string): string | null {
  const name = target.split("|")[0].trim();
  if (name === "") return null;
  return index.byPermalink.get(name) ?? index.byTitle.get(name.toLowerCase()) ?? null;
}

function backlinksFor(files: ScannedFile[], index: ResolutionIndex, targetPath: string): Relation[] {
  const result: Relation[] = [];
  for (const other of files) {
    if (other.path === targetPath || !other.body) continue;
    for (const r of other.body.relations) {
      if (resolveLink(index, r.target) === targetPath) {
        result.push({
          predicate: r.predicate,
          target: r.target,
          resolvedTo: targetPath,
          sourcePath: other.path,
        });
      }
    }
  }
  return result;
}

function toEntity(file: ScannedFile, index: ResolutionIndex, files: ScannedFile[], withFingerprint: boolean): Entity {
  const fm = file.frontmatter;
  const relations = (file.body?.relations ?? []).map((r) => ({
    predicate: r.predicate,
    target: r.target,
    resolvedTo: resolveLink(index, r.target),
  }));

  return {
    path: file.path,
    title: fm?.title ?? filenameTitle(file.path),
    type: fm?.type ?? "note",
    tags: fm?.tags ?? [],
    permalink: fm?.permalink ?? null,
    folder: folderOf(file.path),
    updatedAt: file.updatedAt,
    observations: file.body?.observations ?? [],
    relations,
    backlinks: backlinksFor(files, index, file.path),
    content: file.body?.content ?? "",
    raw: file.raw,
    ...(file.parseError !== null ? { parseError: file.parseError } : {}),
    ...(withFingerprint ? { fingerprint: file.fingerprint } : {}),
  };
}

function filterFiles(files: ScannedFile[], opts: { folder?: string; type?: string; tag?: string }): ScannedFile[] {
  return files.filter((file) => {
    if (opts.folder !== undefined && folderOf(file.path) !== opts.folder) return false;
    if (opts.type !== undefined && (file.frontmatter?.type ?? "note") !== opts.type) return false;
    if (opts.tag !== undefined && !(file.frontmatter?.tags ?? []).includes(opts.tag)) return false;
    return true;
  });
}

function sortEntities(entities: Entity[], opts: ListOptions): Entity[] {
  const sortBy = opts.sortBy ?? "updatedAt";
  const dir = opts.sortDir ?? (sortBy === "updatedAt" ? "desc" : "asc");
  const sign = dir === "desc" ? -1 : 1;
  return [...entities].sort((a, b) => {
    if (sortBy === "title") return sign * a.title.localeCompare(b.title);
    if (sortBy === "type") return sign * a.type.localeCompare(b.type);
    return sign * a.updatedAt.localeCompare(b.updatedAt);
  });
}

/** Derive a kebab-case permalink from a title (basic-memory convention). */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fingerprintMatches(a: Fingerprint, b: Fingerprint): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

async function atomicWrite(absPath: string, data: string): Promise<void> {
  const dir = path.dirname(absPath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(absPath)}.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, data, "utf8");
    await fs.rename(tmp, absPath); // same-directory rename is atomic
  } finally {
    // Best-effort cleanup; after a successful rename the temp file is gone.
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

function assertMarkdownPath(storeRoot: string, relativePath: string): string {
  if (!MD_SUFFIX.test(relativePath)) {
    throw new StoreError("NOT_FOUND", `Not a note path: ${relativePath}`);
  }
  return resolveInsideStore(storeRoot, relativePath);
}

/** Best-effort probe of `basic-memory status` — never throws, never blocks long. */
async function probeSyncStatus(): Promise<SyncStatus> {
  try {
    const { stdout } = await execFileAsync("basic-memory", ["status"], { timeout: 2000 });
    return { available: true, detail: stdout.slice(0, 500) };
  } catch {
    // Not installed, not on PATH, or failed — the dashboard treats this as a
    // status ("sync stale"), not an error.
    return { available: false, detail: null };
  }
}

function validateInput(input: EntityInput): void {
  if (typeof input.title !== "string" || input.title.trim() === "") {
    throw new StoreError("VALIDATION", "Title must be a non-empty string");
  }
  if (!Array.isArray(input.tags) || input.tags.some((t) => typeof t !== "string")) {
    throw new StoreError("VALIDATION", "Tags must be a list of strings");
  }
  if (!Array.isArray(input.observations)) {
    throw new StoreError("VALIDATION", "Observations must be a list");
  }
  if (!Array.isArray(input.relations)) {
    throw new StoreError("VALIDATION", "Relations must be a list");
  }
}

function sameUnknown(
  original: { unknown: { key: string; raw: string }[] },
  input: EntityInput,
): boolean {
  const incoming = input.unknownFrontmatter ?? [];
  if (original.unknown.length !== incoming.length) return false;
  return original.unknown.every((u, i) => incoming[i].key === u.key && incoming[i].raw === u.raw);
}

export function createStore(storeRoot: string): MemoryStore {
  const root = path.resolve(storeRoot);

  const store: MemoryStore = {
    async list(opts = {}) {
      const files = filterFiles(await scanStore(root), opts);
      const index = buildIndex(files);
      return sortEntities(files.map((file) => toEntity(file, index, files, false)), opts);
    },

    async read(relativePath) {
      const files = await scanStore(root);
      const file = files.find((f) => f.path === relativePath);
      if (!file) {
        throw new StoreError("NOT_FOUND", `Note not found: ${relativePath}`, relativePath);
      }
      const index = buildIndex(files);
      return toEntity(file, index, files, true);
    },

    async search(q, opts = {}) {
      const trimmed = q.trim();
      if (trimmed === "") {
        throw new StoreError("VALIDATION", "Search query must not be empty");
      }
      const qLower = trimmed.toLowerCase();
      const files = filterFiles(await scanStore(root), opts);
      const index = buildIndex(files);
      const limit = opts.limit ?? 100;
      const WINDOW = 48;

      const results: SearchResult[] = [];
      for (const file of files) {
        const entity = toEntity(file, index, files, false);
        const bodyText = file.body ? renderBody(file.body) : file.raw;
        const flat = bodyText.replace(/\s+/g, " ").trim();
        const flatLower = flat.toLowerCase();

        let matchedIn: SearchResult["matchedIn"];
        let idx = entity.title.toLowerCase().indexOf(qLower);
        if (idx >= 0) {
          matchedIn = "title";
        } else if (entity.tags.some((t) => t.toLowerCase().includes(qLower))) {
          matchedIn = "tag";
        } else {
          idx = flatLower.indexOf(qLower);
          if (idx < 0) continue;
          matchedIn = "content";
        }

        // A tag can match with no body occurrence (idx stays -1): snippet from
        // the top of the note, no highlight span.
        const start = Math.max(0, idx - WINDOW);
        const end = Math.min(flat.length, idx + trimmed.length + WINDOW);
        results.push({
          path: entity.path,
          title: entity.title,
          type: entity.type,
          folder: entity.folder,
          updatedAt: entity.updatedAt,
          snippet: idx >= 0 ? flat.slice(start, end) : flat.slice(0, trimmed.length + WINDOW * 2),
          matchStart: idx >= 0 ? idx - start : -1,
          matchEnd: idx >= 0 ? idx - start + trimmed.length : -1,
          matchedIn,
        });
        if (results.length >= limit) break;
      }
      return results;
    },

    async create(input, folder = "") {
      validateInput(input);
      const permalink = input.permalink ?? slugify(input.title);
      if (!permalink) {
        throw new StoreError("VALIDATION", `Cannot derive a permalink from title: ${input.title}`);
      }
      const index = buildIndex(await scanStore(root));
      const holder = index.byPermalink.get(permalink);
      if (holder !== undefined) {
        throw new StoreError("PERMALINK_COLLISION", `Permalink "${permalink}" is already used by ${holder}`);
      }
      const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
      const relPath = `${cleanFolder ? cleanFolder + "/" : ""}${permalink}.md`;
      const abs = assertMarkdownPath(root, relPath);
      await atomicWrite(abs, serializeEntityFile({ ...input, permalink }));
      return { path: relPath };
    },

    async update(relativePath, input, ifUnchangedSince) {
      validateInput(input);
      const abs = assertMarkdownPath(root, relativePath);

      const stat = await fs.stat(abs).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw new StoreError("NOT_FOUND", `Note not found: ${relativePath}`, relativePath);
      }
      if (!fingerprintMatches(ifUnchangedSince, { mtimeMs: stat.mtimeMs, size: stat.size })) {
        throw new StoreError(
          "CONFLICT",
          "The note changed on disk since it was read — reload before saving",
          relativePath,
        );
      }

      const raw = await fs.readFile(abs, "utf8");
      const split = splitFrontmatter(raw);
      const originalFm = split.frontmatterRaw !== null ? parseFrontmatter(split.frontmatterRaw) : null;

      // A structured edit re-renders the whole body from the input — if the
      // on-disk body is unparseable, that would silently destroy content the
      // caller never saw. Force the raw source editor instead.
      try {
        parseBody(split.body);
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        throw new StoreError(
          "PARSE_ERROR",
          `Cannot save structured changes to a note with unparseable content (${detail}) — use a raw source write`,
          relativePath,
        );
      }

      // Permalinks: preserve the existing one unless explicitly changed.
      const nextPermalink =
        input.permalink !== undefined && input.permalink !== null
          ? input.permalink
          : (originalFm?.permalink ?? slugify(input.title));
      if ((originalFm?.permalink ?? null) !== nextPermalink) {
        const index = buildIndex(await scanStore(root));
        const holder = index.byPermalink.get(nextPermalink);
        if (holder !== undefined && holder !== relativePath) {
          throw new StoreError("PERMALINK_COLLISION", `Permalink "${nextPermalink}" is already used by ${holder}`);
        }
      }

      const inputWithPermalink: EntityInput = { ...input, permalink: nextPermalink };
      // Unknown frontmatter keys survive every save: when the caller did not
      // echo them back (it only has what it read), carry the file's own keys
      // over. An explicit list — even empty — replaces them.
      inputWithPermalink.unknownFrontmatter =
        input.unknownFrontmatter === undefined
          ? (originalFm?.unknown ?? [])
          : input.unknownFrontmatter;

      // When no modeled frontmatter field changed, keep the original YAML text
      // verbatim so unknown keys and formatting survive the save untouched.
      const preserveRaw =
        originalFm !== null &&
        knownFieldsEqual(originalFm, {
          title: inputWithPermalink.title,
          type: inputWithPermalink.type,
          tags: inputWithPermalink.tags,
          permalink: inputWithPermalink.permalink ?? null,
          unknown: [],
        }) &&
        sameUnknown(originalFm, inputWithPermalink)
          ? split.frontmatterRaw
          : null;

      await atomicWrite(abs, serializeEntityFile(inputWithPermalink, preserveRaw));
      return store.read(relativePath);
    },

    async writeRaw(relativePath, raw, ifUnchangedSince) {
      const abs = assertMarkdownPath(root, relativePath);
      const stat = await fs.stat(abs).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw new StoreError("NOT_FOUND", `Note not found: ${relativePath}`, relativePath);
      }
      if (!fingerprintMatches(ifUnchangedSince, { mtimeMs: stat.mtimeMs, size: stat.size })) {
        throw new StoreError(
          "CONFLICT",
          "The note changed on disk since it was read — reload before saving",
          relativePath,
        );
      }
      await atomicWrite(abs, raw);
      return store.read(relativePath);
    },

    async delete(relativePath) {
      const abs = assertMarkdownPath(root, relativePath);
      await fs.unlink(abs).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") {
          throw new StoreError("NOT_FOUND", `Note not found: ${relativePath}`, relativePath);
        }
        throw e;
      });
    },

    async backlinks(relativePath) {
      const files = await scanStore(root);
      const target = files.find((f) => f.path === relativePath);
      if (!target) {
        throw new StoreError("NOT_FOUND", `Note not found: ${relativePath}`, relativePath);
      }
      return backlinksFor(files, buildIndex(files), relativePath);
    },

    async graph() {
      const files = await scanStore(root);
      const index = buildIndex(files);
      const nodes: GraphNode[] = files.map((file) => ({
        path: file.path,
        title: file.frontmatter?.title ?? filenameTitle(file.path),
        type: file.frontmatter?.type ?? "note",
      }));
      const edges: GraphEdge[] = [];
      for (const file of files) {
        for (const r of file.body?.relations ?? []) {
          edges.push({
            source: file.path,
            predicate: r.predicate,
            target: resolveLink(index, r.target),
            targetLabel: r.target,
          });
        }
      }
      return { nodes, edges };
    },

    async health() {
      const files = await scanStore(root);
      const index = buildIndex(files);

      const parseErrors = files
        .filter((f) => f.parseError !== null)
        .map((f) => ({ path: f.path, error: f.parseError as string }));

      const danglingRelations = [];
      for (const file of files) {
        for (const r of file.body?.relations ?? []) {
          if (resolveLink(index, r.target) === null) {
            danglingRelations.push({ path: file.path, predicate: r.predicate, target: r.target });
          }
        }
      }

      const byPermalink = new Map<string, string[]>();
      for (const file of files) {
        const permalink = file.frontmatter?.permalink;
        if (!permalink) continue;
        byPermalink.set(permalink, [...(byPermalink.get(permalink) ?? []), file.path]);
      }
      const permalinkCollisions = [...byPermalink.entries()]
        .filter(([, paths]) => paths.length > 1)
        .map(([permalink, paths]) => ({ permalink, paths }));

      let storeExists = false;
      try {
        storeExists = (await fs.stat(root)).isDirectory();
      } catch {
        storeExists = false;
      }

      return {
        storeExists,
        entityCount: files.length,
        parseErrors,
        danglingRelations,
        permalinkCollisions,
        sync: await probeSyncStatus(),
      };
    },
  };

  return store;
}
