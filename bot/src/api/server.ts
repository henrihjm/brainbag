import http, {
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { VaultError } from '../types/vault.js';
import { ROUTES, type ApiDeps } from './routes.js';
import { json, respondWithError, toVaultError } from './respond.js';
import { tokenMatches } from './token.js';

export interface VaultServerOptions extends ApiDeps {
  /** Bearer token every request must present. */
  token: string;
}

/**
 * Loopback-only vault API over node:http. Two independent guards keep the
 * store off the network: the server only listens on the configured loopback
 * bind address (validated at config load), and any connection whose remote
 * address is not loopback is destroyed at the socket level before a request is
 * ever parsed. Every route additionally requires the local bearer token.
 */
export function createVaultServer(options: VaultServerOptions): Server {
  const server = http.createServer((req, res) => {
    void handle(options, req, res);
  });
  server.on('connection', (socket) => {
    if (!isLoopbackAddress(socket.remoteAddress)) {
      socket.destroy();
    }
  });
  return server;
}

/** True only for loopback forms (IPv4, IPv6, and IPv4-mapped IPv6). */
export function isLoopbackAddress(address: string | null | undefined): boolean {
  if (address === null || address === undefined || address === '') return false;
  const normalized = address.replace(/^::ffff:/, '');
  return normalized === '127.0.0.1' || normalized === '::1';
}

async function handle(
  options: VaultServerOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    requireBearerToken(req, options.token);
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const handler = ROUTES[`${req.method} ${url.pathname}`];
    if (handler === undefined) {
      throw new VaultError(
        'not_implemented',
        `${req.method} ${url.pathname} is not implemented by the bot's vault API.`,
      );
    }
    const payload = await handler(options, { req, url });
    json(res, 200, payload);
  } catch (cause) {
    if (cause instanceof UnauthorizedError) {
      json(res, 401, { kind: 'io', message: cause.message });
      return;
    }
    respondWithError(res, toVaultError(cause));
  }
}

/**
 * Rejection for a missing or wrong bearer token. Kept separate from VaultError
 * because the copied client-side VaultErrorKind union has no auth kind — the
 * response body still carries `{kind: 'io', message}` so the client parses it.
 */
class UnauthorizedError extends Error {}

/**
 * 401 for anything the token check rejects.
 */
function requireBearerToken(req: IncomingMessage, token: string): void {
  const header = req.headers['authorization'];
  if (header === undefined) {
    throw new UnauthorizedError(
      'Unauthorized: present the local API token as an "Authorization: Bearer <token>" header.',
    );
  }
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (match === null || !tokenMatches(match[1] ?? '', token)) {
    throw new UnauthorizedError(
      'Unauthorized: the presented token does not match the local API token.',
    );
  }
}
