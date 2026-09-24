import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface JournalEntry {
  readonly id: string;
  readonly file: string;
  readonly writtenAt: string;
}

function parseEntry(value: unknown): JournalEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, file, writtenAt } = value as Record<string, unknown>;
  if (typeof id !== 'string' || typeof file !== 'string' || typeof writtenAt !== 'string') {
    return null;
  }
  return { id, file, writtenAt };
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
      raw = await readFile(path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return journal;
      throw err;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const value of parsed) {
        const entry = parseEntry(value);
        if (entry) journal.entries.set(entry.id, entry);
      }
    }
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
    await writeFile(tmp, JSON.stringify([...this.entries.values()], null, 2), 'utf8');
    await rename(tmp, this.path);
  }
}
