import type { Db } from '../db';
import { deviceRepo } from '../sync/devices';
import { requireDevice, requireSession } from './guard';
import { jsonResponse, readJsonBody } from './http';
import { generateDeviceToken, sha256Hex } from './tokens';

/**
 * Device route handlers — spec (art_bnlQPtx5).
 *
 * `POST /api/devices` requires the sign-in session: minting is the one thing
 * a browser session is for. `GET /api/devices` and `DELETE /api/devices/:id`
 * require a `bgs_` device token. The minted token is returned exactly once
 * and only its sha256 is stored; revoking a device makes its very next
 * request a 401 — no grace window.
 *
 * Like the auth handlers, these are framework-agnostic factories over
 * injected dependencies; the route files under src/app/api wire the real ones.
 */

export interface DeviceHandlersDeps {
  db: Db;
  /** Injectable clock for the session guard; routes use the real one. */
  now?(): Date;
}

function toDeviceJson(device: {
  id: string;
  name: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
}) {
  return {
    id: device.id,
    name: device.name,
    createdAt: device.createdAt,
    lastSeenAt: device.lastSeenAt,
    revokedAt: device.revokedAt,
  };
}

/** Device names are display labels: trimmed, non-empty, at most 64 chars. */
function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  return name.length > 0 && name.length <= 64 ? name : null;
}

export function createDeviceHandlers(deps: DeviceHandlersDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());

  async function createDevice(req: Request): Promise<Response> {
    const session = await requireSession(req, db, now());
    if (!session.ok) return session.response;

    const body = await readJsonBody(req);
    const name = sanitizeName(body?.name);
    if (!name) return jsonResponse(400, { error: 'invalid_name' });

    const token = generateDeviceToken();
    const device = await deviceRepo.create(db, {
      userId: session.value.userId,
      name,
      tokenHash: sha256Hex(token),
    });
    // The plaintext token appears here and nowhere else — shown exactly once.
    return jsonResponse(201, { device: toDeviceJson(device), token });
  }

  async function listDevices(req: Request): Promise<Response> {
    const caller = await requireDevice(req, db);
    if (!caller.ok) return caller.response;

    const rows = await deviceRepo.list(db, caller.value.userId);
    return jsonResponse(200, {
      devices: rows.map((device) => ({
        ...toDeviceJson(device),
        current: device.id === caller.value.id,
      })),
    });
  }

  async function revokeDevice(
    req: Request,
    deviceId: string,
  ): Promise<Response> {
    const caller = await requireDevice(req, db);
    if (!caller.ok) return caller.response;

    // Scoping by the caller's user id makes revoking another user's device
    // (or an unknown id) indistinguishable from a double revoke: not found.
    const revoked = await deviceRepo.revoke(db, caller.value.userId, deviceId);
    if (!revoked) return jsonResponse(404, { error: 'not_found' });
    return new Response(null, { status: 204 });
  }

  return { createDevice, listDevices, revokeDevice } as const;
}
