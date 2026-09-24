import type { IncomingMessage, ServerResponse } from 'node:http';
import { VaultError } from '../types/vault.js';

/** HTTP status mapping for the vault error kinds, matching the dev server. */
export function statusFor(error: VaultError): number {
  if (error instanceof VaultError && error.name === 'NoteNotFoundError')
    return 404;
  if (error.kind === 'not_implemented') return 501;
  if (error.kind === 'invalid_input') return 400;
  return 500;
}

export function json(
  res: ServerResponse,
  status: number,
  payload: unknown,
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

export function respondWithError(res: ServerResponse, error: VaultError): void {
  json(res, statusFor(error), { kind: error.kind, message: error.message });
}

/** Every error response body carries `{kind, message}` — the shape src/vault/HttpVaultClient.ts parses. */
export function toVaultError(cause: unknown): VaultError {
  if (cause instanceof VaultError) return cause;
  const message = cause instanceof Error ? cause.message : String(cause);
  return new VaultError('io', message);
}

const MAX_BODY_BYTES = 1024 * 1024;

/** Read and parse a JSON request body; oversized or malformed bodies are 4xx. */
export function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let data = '';
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(
          new VaultError(
            'invalid_input',
            'Request body too large (limit is 1 MiB).',
          ),
        );
        req.destroy();
        return;
      }
      data += chunk.toString();
    });
    req.on('end', () => {
      if (data.trim() === '') {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(data) as unknown);
      } catch (cause) {
        reject(
          new VaultError(
            'invalid_input',
            `Invalid JSON body: ${String(cause)}`,
          ),
        );
      }
    });
    req.on('error', reject);
  });
}
