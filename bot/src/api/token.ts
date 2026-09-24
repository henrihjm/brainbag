import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Local API bearer token: generated with crypto.randomBytes on first run and
 * stored at the configured token_file with mode 0600 (owner read/write only).
 * An existing token file is reused and re-chmodded to 0600 in case a careless
 * copy loosened it. Comparison against presented tokens is constant-time
 * (timingSafeEqual) so response timing cannot leak the secret.
 */

export class TokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenError';
  }
}

export async function loadOrCreateToken(
  tokenFilePath: string,
): Promise<string> {
  const target = path.resolve(tokenFilePath);
  const existing = await readExistingToken(target);
  if (existing !== null) return existing;
  const token = randomBytes(32).toString('base64url');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, token + '\n', { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(target, 0o600);
  return token;
}

/** Constant-time equality for presented vs stored bearer tokens. */
export function tokenMatches(presented: string, stored: string): boolean {
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(stored, 'utf8');
  if (a.length !== b.length) {
    // Length mismatch cannot use timingSafeEqual directly; burn one compare
    // against itself so both paths take comparable time.
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

async function readExistingToken(target: string): Promise<string | null> {
  let raw: string;
  try {
    raw = await fs.readFile(target, 'utf8');
  } catch (cause) {
    if (isMissingFileError(cause)) return null;
    throw new TokenError(
      `Could not read the API token file ${target}: ${String(cause)}`,
    );
  }
  const token = raw.trim();
  if (token === '') {
    throw new TokenError(
      `The API token file ${target} is empty. Delete it and restart the bot to generate a new token.`,
    );
  }
  await fs.chmod(target, 0o600).catch(() => undefined);
  return token;
}

function isMissingFileError(cause: unknown): boolean {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    (cause as { code?: string }).code === 'ENOENT'
  );
}
