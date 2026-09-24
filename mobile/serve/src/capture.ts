import { rename, writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { buildNoteBody } from "./frontmatter.js";
import type { CaptureJournal } from "./journal.js";
import { slugify } from "./slug.js";
import { resolveVaultDir, uniquePath } from "./vault.js";

export const DEFAULT_CAPTURE_FOLDER = "captures";
const MAX_TITLE_LENGTH = 300;

export interface CaptureWrite {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly folder: string;
}

/**
 * The note title a capture is filed under: the explicit title when present,
 * otherwise the first line of the text (the capture form makes title optional).
 */
export function titleForCapture(input: {
  title?: string;
  text: string;
}): string {
  const explicit = input.title?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
  const firstLine = input.text.trimStart().split("\n", 1)[0] ?? "";
  const derived = firstLine.trim().slice(0, MAX_TITLE_LENGTH).trim();
  return derived.length > 0 ? derived : "Untitled capture";
}

function safeToken(id: string): string {
  const token = id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return token.length > 0 ? token : "capture";
}

function toPosix(p: string): string {
  return p.split("\\").join("/");
}

/**
 * Writes one capture as a well-formed note and lets basic-memory's watcher
 * normalize it. The write is atomic — temp file, then rename on the same
 * filesystem — so the watcher never indexes a half-written file. The journal
 * entry lands only after the rename has committed (mark-written-after-ack),
 * so a crash between the two leaves the retry free to write the note again.
 * Returns the vault-relative path of the written note.
 */
export async function writeCapture(
  vaultRoot: string,
  journal: CaptureJournal,
  input: CaptureWrite,
): Promise<string> {
  const { vault, dir } = await resolveVaultDir(vaultRoot, input.folder);
  const target = await uniquePath(dir, slugify(input.title));
  const tmp = `${target}.tmp-${safeToken(input.id)}`;
  await writeFile(tmp, buildNoteBody(input.title, input.text), "utf8");
  await rename(tmp, target);
  const relPath = toPosix(relative(vault, target));
  await journal.markWritten(input.id, relPath);
  return relPath;
}
