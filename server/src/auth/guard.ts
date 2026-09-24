import type { Db } from '../db';
import { deviceRepo } from '../sync/devices';
import type { DeviceRecord } from '../sync/devices';
import { jsonResponse, readCookie } from './http';
import type { SessionRecord } from './sessions';
import { SESSION_COOKIE, sessionRepo } from './sessions';
import { DEVICE_TOKEN_PREFIX, sha256Hex } from './tokens';

/**
 * Auth guards for the API routes — spec (art_bnlQPtx5).
 *
 * Two credential types, never interchangeable: a `bgs_` device token in the
 * `Authorization: Bearer` header authenticates sync and device-management
 * calls; a browser session cookie authenticates device minting during
 * sign-in. Every request re-resolves the credential, so revocation is
 * effective on the very next call — no grace window, no cached identity.
 */

export type GuardResult<T> =
  { ok: true; value: T } | { ok: false; response: Response };

function unauthorized(): Response {
  return jsonResponse(
    401,
    { error: 'unauthorized' },
    { 'www-authenticate': 'Bearer' },
  );
}

/**
 * Resolve the caller's device from its `bgs_` bearer token. Unknown,
 * revoked, malformed, and missing tokens all land on the same 401 — a
 * revoked device cannot tell an invalid token from a lost one. Success also
 * records activity (`lastSeenAt` drives the device list in the UI).
 */
export async function requireDevice(
  req: Request,
  db: Db,
): Promise<GuardResult<DeviceRecord>> {
  const header = req.headers.get('authorization');
  const token = header?.startsWith('Bearer ')
    ? header.slice('Bearer '.length).trim()
    : '';
  if (!token.startsWith(DEVICE_TOKEN_PREFIX)) {
    return { ok: false, response: unauthorized() };
  }
  const device = await deviceRepo.findByTokenHash(db, sha256Hex(token));
  if (!device) return { ok: false, response: unauthorized() };
  await deviceRepo.touch(db, device.id);
  return { ok: true, value: device };
}

/** Resolve the browser session from the sign-in cookie. */
export async function requireSession(
  req: Request,
  db: Db,
  now: Date = new Date(),
): Promise<GuardResult<SessionRecord>> {
  const token = readCookie(req.headers.get('cookie'), SESSION_COOKIE);
  if (!token) return { ok: false, response: unauthorized() };
  const session = await sessionRepo.findLive(db, token, now);
  if (!session) return { ok: false, response: unauthorized() };
  return { ok: true, value: session };
}
