import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Atomic file write: content lands in a temp file in the target's own
 * directory (rename is only atomic within one filesystem), then renames over
 * the target. A failed write never leaves a half-written note behind — either
 * the old content or the new content, nothing between.
 *
 * `rename` is injectable so tests can fail the rename step without module
 * mocking; production callers omit it.
 */
export async function atomicWriteFile(
  targetPath: string,
  content: string,
  rename: typeof fs.rename = fs.rename,
): Promise<void> {
  const directory = path.dirname(targetPath);
  const tempPath = path.join(
    directory,
    `.${path.basename(targetPath)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fs.writeFile(tempPath, content, 'utf8');
    await rename(tempPath, targetPath);
  } catch (cause) {
    await cleanupTemp(tempPath);
    throw cause;
  }
}

async function cleanupTemp(tempPath: string): Promise<void> {
  try {
    await fs.unlink(tempPath);
  } catch {
    // Nothing to clean (write never landed) or already gone — the original
    // failure below is the one that matters.
  }
}
