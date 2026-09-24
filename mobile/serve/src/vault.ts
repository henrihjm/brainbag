import { mkdir, open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';

/** Thrown when a client-supplied path would leave the vault or is malformed. */
export class VaultPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultPathError';
  }
}

/** Windows drive letters and UNC paths, which the leading-`/` check misses. */
const WINDOWS_ABSOLUTE = /^([a-zA-Z]:[\\/]|\\\\)/;

function toSegments(rawPath: string): string[] {
  return rawPath
    .split(/[\\/]+/)
    .filter((segment) => segment.length > 0 && segment !== '.');
}

/**
 * Validates a client-supplied relative path (capture folder or note path):
 * relative, no ".." segments, no NUL. Containment is additionally re-checked
 * against realpaths after resolution, so symlink escapes are caught too.
 */
export function assertSafeRelativePath(value: string, label: string): void {
  if (value.length === 0) throw new VaultPathError(`${label} must not be empty`);
  if (value.includes('\0')) throw new VaultPathError(`${label} must not contain NUL`);
  if (value.startsWith('/') || WINDOWS_ABSOLUTE.test(value)) {
    throw new VaultPathError(`${label} must be a relative path`);
  }
  if (toSegments(value).includes('..')) {
    throw new VaultPathError(`${label} must not contain ".."`);
  }
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep);
}

function toPosix(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/');
}

export interface ResolvedVaultDir {
  /** Realpath of the vault root — the containment anchor. */
  readonly vault: string;
  /** Realpath of the requested folder inside it (created when missing). */
  readonly dir: string;
}

/**
 * Resolves a client-supplied folder to a directory inside the vault, creating
 * it when missing. Symlink escapes are rejected: if the resolved realpath is
 * not contained in the vault's realpath, the folder is refused.
 */
export async function resolveVaultDir(vaultRoot: string, folder: string): Promise<ResolvedVaultDir> {
  assertSafeRelativePath(folder, 'folder');
  const vault = await realpath(vaultRoot);
  const target = join(vault, ...toSegments(folder));
  await mkdir(target, { recursive: true });
  const dir = await realpath(target);
  if (!isInside(vault, dir)) throw new VaultPathError('folder escapes the vault');
  return { vault, dir };
}

/** First free path for a slug: `slug.md`, then `slug-2.md`, `slug-3.md`, … */
export async function uniquePath(dir: string, slug: string): Promise<string> {
  let candidate = join(dir, `${slug}.md`);
  let n = 2;
  while (await fileExists(candidate)) {
    candidate = join(dir, `${slug}-${n}.md`);
    n += 1;
  }
  return candidate;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

export interface NoteSummary {
  readonly path: string;
  readonly title: string;
  readonly modified: string;
}

interface ListedNote extends NoteSummary {
  readonly mtimeMs: number;
}

const TITLE_LINE = /^title:\s*(.+)$/;

/** Newest-first walk of the vault's Markdown notes. */
export async function listNotes(vaultRoot: string): Promise<NoteSummary[]> {
  const vault = await realpath(vaultRoot);
  const found: ListedNote[] = [];
  await walk(vault, '', found);
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found.map(({ mtimeMs: _mtimeMs, ...note }) => note);
}

async function walk(absDir: string, relDir: string, out: ListedNote[]): Promise<void> {
  const items = await readdir(absDir, { withFileTypes: true });
  for (const item of items) {
    if (item.name.startsWith('.')) continue;
    const relPath = relDir === '' ? item.name : `${relDir}/${item.name}`;
    // Symlinks are skipped in listings: they may point anywhere, or loop.
    if (item.isDirectory()) {
      await walk(join(absDir, item.name), relPath, out);
    } else if (item.isFile() && item.name.toLowerCase().endsWith('.md')) {
      const abs = join(absDir, item.name);
      const [info, head] = await Promise.all([stat(abs), readHead(abs)]);
      out.push({
        path: relPath,
        title: extractTitle(head, item.name),
        modified: info.mtime.toISOString(),
        mtimeMs: info.mtimeMs,
      });
    }
  }
}

async function readHead(absPath: string, bytes = 2048): Promise<string> {
  const handle = await open(absPath, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

function extractTitle(head: string, filename: string): string {
  const { frontmatter } = splitFrontmatter(head);
  const match = TITLE_LINE.exec(frontmatter);
  const rawTitle = match?.[1];
  if (rawTitle !== undefined) return unquoteYamlScalar(rawTitle.trim());
  return filename.replace(/\.md$/i, '');
}

function unquoteYamlScalar(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // Not a quoted scalar after all — fall through and use the raw text.
    }
  }
  return value;
}

const FRONTMATTER_OPEN = /^---\r?\n/;
const FRONTMATTER_CLOSE = /^---\r?\n/m;

export function splitFrontmatter(raw: string): { frontmatter: string; body: string } {
  const open = FRONTMATTER_OPEN.exec(raw);
  if (!open) return { frontmatter: '', body: raw };
  const rest = raw.slice(open[0].length);
  const close = FRONTMATTER_CLOSE.exec(rest);
  if (!close) return { frontmatter: '', body: raw };
  return {
    frontmatter: rest.slice(0, close.index),
    body: rest.slice(close.index + close[0].length),
  };
}

export interface NoteDetail {
  readonly path: string;
  readonly title: string;
  readonly markdown: string;
  readonly modified: string;
}

/**
 * Reads one note by vault-relative path. Paths that escape the vault (traversal
 * or symlink) and missing files both return null — the caller answers 404.
 */
export async function readNote(vaultRoot: string, notePath: string): Promise<NoteDetail | null> {
  assertSafeRelativePath(notePath, 'note path');
  if (!notePath.toLowerCase().endsWith('.md')) return null;
  const vault = await realpath(vaultRoot);
  const candidate = resolve(vault, ...toSegments(notePath));
  let realFile: string;
  try {
    realFile = await realpath(candidate);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  if (!isInside(vault, realFile)) return null;
  const info = await stat(realFile);
  if (!info.isFile()) return null;
  const raw = await readFile(realFile, 'utf8');
  const { frontmatter, body } = splitFrontmatter(raw);
  const title = titleFromFrontmatter(frontmatter) ?? basename(realFile).replace(/\.md$/i, '');
  return { path: toPosix(relative(vault, realFile)), title, markdown: body, modified: info.mtime.toISOString() };
}

function titleFromFrontmatter(frontmatter: string): string | null {
  const match = TITLE_LINE.exec(frontmatter);
  const rawTitle = match?.[1];
  return rawTitle === undefined ? null : unquoteYamlScalar(rawTitle.trim());
}

/** Existence check used to map search results (permalinks) to vault paths. */
export async function vaultHasFile(vaultRoot: string, relPath: string): Promise<boolean> {
  try {
    const info = await stat(join(vaultRoot, relPath));
    return info.isFile();
  } catch {
    return false;
  }
}
