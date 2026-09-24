import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface JournalEntry {
  readonly id: string;
  readonly file: string;
  readonly writtenAt: string;
}

function parseEntry(value: unknown): JournalEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, file, writtenAt } = value as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    typeof file !== "string" ||
    typeof writtenAt !== "string"
  ) {
    return null;
  }
  return { id, file, writtenAt };
}

function parseJournalFile(
  raw: string,
): { ok: true; entries: JournalEntry[] } | { ok: false } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  if (!Array.isArray(parsed)) return { ok: false };
  const entries: JournalEntry[] = [];
  for (const value of parsed) {
    const entry = parseEntry(value);
    if (entry) entries.push(entry);
  }
  return { ok: true, entries };
}

/**
 * Idempotency ledger for captures: a retried POST with a known client id
 * replays the original result instead of writing a second note. The ledger is
 * persisted atomically (temp + rename) so it survives restarts and crashes —
 * it is the only state `brainbag serve` keeps outside the vault itself.
 */
export class CaptureJournal {
  private readonly entries = new Map<string, JournalEntry>();
  /** Serializes persist() calls; stays alive even when one persist fails. */
  private pending: Promise<void> = Promise.resolve();

  private constructor(readonly path: string) {}

  static async load(path: string): Promise<CaptureJournal> {
    const journal = new CaptureJournal(path);
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return journal;
      throw err;
    }
    const parsed = parseJournalFile(raw);
    if (parsed.ok) {
      for (const entry of parsed.entries) journal.entries.set(entry.id, entry);
      return journal;
    }
    // A corrupt ledger must not take the server down: quarantine the file for
    // forensics and start empty. Worst case is one duplicate on a retried
    // capture; a boot crash would block every capture.
    console.warn(
      `journal file is corrupt; quarantining and starting empty: ${path}`,
    );
    await rename(path, `${path}.corrupt-${Date.now()}`).catch(() => undefined);
    return journal;
  }

  lookup(id: string): JournalEntry | undefined {
    return this.entries.get(id);
  }

  /**
   * Records a written capture. The in-memory map is updated synchronously (so
   * concurrent replays of the same id dedupe immediately); the returned
   * promise resolves only once the ledger is durably on disk.
   */
  markWritten(id: string, file: string): Promise<void> {
    this.entries.set(id, { id, file, writtenAt: new Date().toISOString() });
    const persist = this.pending.then(() => this.persist());
    this.pending = persist.catch(() => undefined);
    return persist;
  }

  private async persist(): Promise<void> {
    const tmp = `${this.path}.tmp`;
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(
      tmp,
      JSON.stringify([...this.entries.values()], null, 2),
      "utf8",
    );
    await rename(tmp, this.path);
  }
}
