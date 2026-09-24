import { beforeEach, describe, expect, it } from 'vitest';

import { devices as devicesTable } from '../db/schema';
import type { Db } from '../db';
import { createTestDb } from '../db/test-db';
import { createAuthHandlers } from './handlers';
import type { Mailer } from './mailer';
import { createDeviceHandlers } from './device-handlers';
import { requireDevice } from './guard';
import type { GuardResult } from './guard';
import { deviceRepo } from '../sync/devices';
import { sha256Hex } from './tokens';

/** Narrow a guard result to its 401 response, or fail the test. */
function guardStatus<T>(result: GuardResult<T>): number {
  if (result.ok) throw new Error('expected the guard to reject');
  return result.response.status;
}

/** Narrow a guard result to its device record, or fail the test. */
function guardDevice<T>(result: GuardResult<T>): T {
  if (!result.ok) throw new Error('expected the guard to accept');
  return result.value;
}

/**
 * Device tokens — spec acceptance (art_bnlQPtx5): any /api/devices or
 * /api/sync/* call without a valid token returns 401; a minted bgs_ token is
 * shown exactly once and stored only as a hash; a revoked token gets 401 on
 * its very next request, no grace window; a device token never mints devices
 * (only the sign-in session does) and a session never authenticates device
 * management.
 *
 * The clock stays on real time (codeRepo.issue stamps createdAt with the
 * real clock) and only ever moves forward, for the expiry tests.
 */

const BASE = 'https://sync.brainbag.test';

describe('device handlers', () => {
  let db: Db;
  let clock: Date;
  let sent: { email: string; code: string }[];
  let devices: ReturnType<typeof createDeviceHandlers>;
  let handlers: ReturnType<typeof createAuthHandlers>;

  beforeEach(() => {
    db = createTestDb();
    clock = new Date();
    sent = [];
    const mailer: Mailer = {
      transport: 'log',
      async send(email, code) {
        sent.push({ email, code });
      },
    };
    devices = createDeviceHandlers({ db, now: () => clock });
    handlers = createAuthHandlers({ db, mailer, now: () => clock });
  });

  function jsonRequest(
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) {
    return new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  function bearerRequest(
    path: string,
    method: 'GET' | 'DELETE',
    token: string | null,
  ) {
    return new Request(`${BASE}${path}`, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  }

  /** The real flow: magic-link sign-in → session cookie. */
  async function signIn(email: string): Promise<string> {
    await handlers.magicLink(jsonRequest('/api/auth/magic-link', { email }));
    const code = sent.at(-1)!.code;
    const verify = await handlers.verify(
      jsonRequest('/api/auth/verify', { email, code }),
    );
    expect(verify.status).toBe(200);
    const cookie = verify.headers
      .getSetCookie()
      .find((c) => c.startsWith('bgs_session='));
    expect(cookie).toBeDefined();
    return cookie!.split(';')[0].split('=').slice(1).join('=');
  }

  async function mintDevice(
    sessionToken: string,
    name: string,
  ): Promise<{ res: Response; token: string | null; deviceId: string | null }> {
    const res = await devices.createDevice(
      jsonRequest(
        '/api/devices',
        { name },
        { cookie: `bgs_session=${sessionToken}` },
      ),
    );
    if (res.status !== 201) return { res, token: null, deviceId: null };
    const body = (await res.json()) as {
      device: { id: string };
      token: string;
    };
    return { res, token: body.token, deviceId: body.device.id };
  }

  it('mints a bgs_ token shown exactly once and stored only as a hash', async () => {
    const session = await signIn('alice@example.com');
    const { res, token, deviceId } = await mintDevice(session, 'studio Mac');
    expect(res.status).toBe(201);
    expect(token).toMatch(/^bgs_/);

    const rows = await db.select().from(devicesTable);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(deviceId);
    expect(rows[0]!.name).toBe('studio Mac');
    // At rest there is only the digest — the plaintext is unrecoverable.
    expect(rows[0]!.tokenHash).toBe(sha256Hex(token!));
    expect(rows[0]!.tokenHash).not.toBe(token);
  });

  it('mints distinct tokens per device', async () => {
    const session = await signIn('alice@example.com');
    const first = await mintDevice(session, 'studio Mac');
    const second = await mintDevice(session, 'travel laptop');
    expect(first.res.status).toBe(201);
    expect(second.res.status).toBe(201);
    expect(second.token).not.toBe(first.token);
  });

  it('rejects device minting without the sign-in session', async () => {
    const noCookie = await devices.createDevice(
      jsonRequest('/api/devices', { name: 'studio Mac' }),
    );
    expect(noCookie.status).toBe(401);

    const garbageCookie = await devices.createDevice(
      jsonRequest(
        '/api/devices',
        { name: 'studio Mac' },
        { cookie: 'bgs_session=not-a-session' },
      ),
    );
    expect(garbageCookie.status).toBe(401);
  });

  it('rejects device minting with an expired session', async () => {
    const session = await signIn('alice@example.com');
    clock = new Date(clock.getTime() + 16 * 60 * 1000);
    const res = await devices.createDevice(
      jsonRequest(
        '/api/devices',
        { name: 'studio Mac' },
        { cookie: `bgs_session=${session}` },
      ),
    );
    expect(res.status).toBe(401);
  });

  it('rejects invalid device names with 400', async () => {
    const session = await signIn('alice@example.com');
    for (const name of ['', '   ', 'x'.repeat(65), 42, null]) {
      const res = await devices.createDevice(
        jsonRequest(
          '/api/devices',
          { name },
          { cookie: `bgs_session=${session}` },
        ),
      );
      expect(res.status).toBe(400);
    }
  });

  it('device list, revocation, and cross-user scoping', async () => {
    const alice = await signIn('alice@example.com');
    const bob = await signIn('bob@example.com');
    const a1 = await mintDevice(alice, 'studio Mac');
    const a2 = await mintDevice(alice, 'travel laptop');
    const b1 = await mintDevice(bob, 'bob phone');

    // Listing requires a device token — none, malformed, or unknown → 401.
    expect(
      (await devices.listDevices(bearerRequest('/api/devices', 'GET', null)))
        .status,
    ).toBe(401);
    expect(
      (
        await devices.listDevices(
          bearerRequest('/api/devices', 'GET', 'not-a-token'),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await devices.listDevices(
          bearerRequest('/api/devices', 'GET', `bgs_${'z'.repeat(40)}`),
        )
      ).status,
    ).toBe(401);

    // Alice sees only her devices, with the calling one marked current, and
    // no item ever carries token material.
    const list = await devices.listDevices(
      bearerRequest('/api/devices', 'GET', a1.token),
    );
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      devices: Array<Record<string, unknown>>;
    };
    expect(body.devices).toHaveLength(2);
    expect(body.devices.map((d) => d.id).sort()).toEqual(
      [a1.deviceId, a2.deviceId].sort(),
    );
    expect(body.devices.find((d) => d.id === a1.deviceId)?.current).toBe(true);
    expect(body.devices.find((d) => d.id === a2.deviceId)?.current).toBe(false);
    for (const device of body.devices) {
      expect('token' in device).toBe(false);
      expect('tokenHash' in device).toBe(false);
    }

    // A successful pass records lastSeenAt.
    const [row] = await db.select().from(devicesTable);
    expect(row!.lastSeenAt).not.toBeNull();

    // Revoking another user's device is "not found", and bob's device survives.
    const crossUser = await devices.revokeDevice(
      bearerRequest(`/api/devices/${b1.deviceId}`, 'DELETE', a1.token),
      b1.deviceId!,
    );
    expect(crossUser.status).toBe(404);
    expect(
      (
        await devices.listDevices(
          bearerRequest('/api/devices', 'GET', b1.token),
        )
      ).status,
    ).toBe(200);

    // Revoking one's own device: 204, then 401 on the very next request —
    // no grace window.
    const revoke = await devices.revokeDevice(
      bearerRequest(`/api/devices/${a1.deviceId}`, 'DELETE', a1.token),
      a1.deviceId!,
    );
    expect(revoke.status).toBe(204);
    expect(
      (
        await devices.listDevices(
          bearerRequest('/api/devices', 'GET', a1.token),
        )
      ).status,
    ).toBe(401);

    // Double revoke reads as not found.
    const again = await devices.revokeDevice(
      bearerRequest(`/api/devices/${a1.deviceId}`, 'DELETE', a2.token!),
      a1.deviceId!,
    );
    expect(again.status).toBe(404);
  });

  it('a session cookie never authenticates device management, and a device token never mints', async () => {
    const session = await signIn('alice@example.com');
    const minted = await mintDevice(session, 'studio Mac');

    const listWithCookie = new Request(`${BASE}/api/devices`, {
      headers: { cookie: `bgs_session=${session}` },
    });
    expect((await devices.listDevices(listWithCookie)).status).toBe(401);

    const mintWithToken = new Request(`${BASE}/api/devices`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${minted.token}`,
      },
      body: JSON.stringify({ name: 'another device' }),
    });
    expect((await devices.createDevice(mintWithToken)).status).toBe(401);
  });
});

describe('requireDevice guard (the middleware /api/sync/* will mount)', () => {
  let db: Db;
  let sent: { email: string; code: string }[];

  beforeEach(() => {
    db = createTestDb();
    sent = [];
  });

  function jsonRequest(
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) {
    return new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  async function mintToken(email: string, name: string): Promise<string> {
    const mailer: Mailer = {
      transport: 'log',
      async send(email, code) {
        sent.push({ email, code });
      },
    };
    const handlers = createAuthHandlers({ db, mailer });
    const devices = createDeviceHandlers({ db });
    await handlers.magicLink(jsonRequest('/api/auth/magic-link', { email }));
    const verify = await handlers.verify(
      jsonRequest('/api/auth/verify', { email, code: sent.at(-1)!.code }),
    );
    expect(verify.status).toBe(200);
    const cookie = verify.headers
      .getSetCookie()
      .find((c) => c.startsWith('bgs_session='));
    const mint = await devices.createDevice(
      jsonRequest(
        '/api/devices',
        { name },
        {
          cookie: `bgs_session=${cookie!
            .split(';')[0]
            .split('=')
            .slice(1)
            .join('=')}`,
        },
      ),
    );
    expect(mint.status).toBe(201);
    return ((await mint.json()) as { token: string }).token;
  }

  it('missing, malformed, unknown, and revoked tokens all get 401; a valid one resolves', async () => {
    const token = await mintToken('alice@example.com', 'studio Mac');

    const missing = await requireDevice(
      new Request(`${BASE}/api/sync/manifest`),
      db,
    );
    expect(missing.ok).toBe(false);
    expect(guardStatus(missing)).toBe(401);

    const malformed = await requireDevice(
      new Request(`${BASE}/api/sync/manifest`, {
        headers: { authorization: 'Basic c29tZXRoaW5n' },
      }),
      db,
    );
    expect(malformed.ok).toBe(false);
    expect(guardStatus(malformed)).toBe(401);

    const unknown = await requireDevice(
      new Request(`${BASE}/api/sync/manifest`, {
        headers: { authorization: `Bearer bgs_${'z'.repeat(40)}` },
      }),
      db,
    );
    expect(unknown.ok).toBe(false);
    expect(guardStatus(unknown)).toBe(401);

    const ok = await requireDevice(
      new Request(`${BASE}/api/sync/manifest`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      db,
    );
    expect(ok.ok).toBe(true);
    expect(guardDevice(ok).name).toBe('studio Mac');

    // After revocation, the guard resolves to 401 — the exact behavior every
    // /api/sync/* route inherits by mounting this guard.
    await deviceRepo.revoke(db, guardDevice(ok).userId, guardDevice(ok).id);
    const revoked = await requireDevice(
      new Request(`${BASE}/api/sync/manifest`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      db,
    );
    expect(revoked.ok).toBe(false);
    expect(guardStatus(revoked)).toBe(401);
  });
});
