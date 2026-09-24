/**
 * Typed client for the brainbag local API. Privacy posture (spec D4): the
 * client refuses to talk to anything that is not loopback — even if settings
 * were somehow pointed elsewhere — so "no arrow leaves the machine" holds by
 * construction, not by configuration discipline.
 */
import type {
  CaptureRequest,
  CaptureResult,
  HealthInfo,
  NoteListItem,
} from './contract';

export interface ApiClientConfig {
  baseUrl: string;
  /** Bearer token from `~/.brainbag/local-api-token`. */
  token: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Per-request timeout (spec's Ollama budget is 20s; API calls are quicker). */
  timeoutMs?: number;
}

/**
 * Failures are a closed set so every consumer can name the user-facing fix.
 * `unreachable` → start the server; `unauthorized` → paste the token;
 * `serverError` → surface the status; `invalidResponse` → version mismatch.
 */
export type ApiFailure =
  | { kind: 'unreachable'; baseUrl: string }
  | { kind: 'unauthorized' }
  | { kind: 'serverError'; status: number }
  | { kind: 'invalidResponse'; detail: string }
  | { kind: 'refusedNonLoopback'; baseUrl: string };

export type ApiResult<T> = { ok: true; data: T } | { ok: false; failure: ApiFailure };

const DEFAULT_TIMEOUT_MS = 10_000;

/** Hostnames the client will ever connect to. Loopback only, by construction. */
export function isLoopbackHost(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    return (
      hostname === '127.0.0.1' ||
      hostname === 'localhost' ||
      hostname === '::1' ||
      hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function joinUrl(baseUrl: string, path: string, query?: Record<string, string>): string {
  const url = new URL(path, `${baseUrl.replace(/\/$/, '')}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

async function request<T>(
  config: ApiClientConfig,
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; query?: Record<string, string>; auth: boolean },
): Promise<ApiResult<T>> {
  if (!isLoopbackHost(config.baseUrl)) {
    return { ok: false, failure: { kind: 'refusedNonLoopback', baseUrl: config.baseUrl } };
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.auth) headers.Authorization = `Bearer ${config.token}`;

    const response = await (config.fetchImpl ?? fetch)(
      joinUrl(config.baseUrl, path, options.query),
      {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      },
    );

    if (response.status === 401) {
      return { ok: false, failure: { kind: 'unauthorized' } };
    }
    if (!response.ok) {
      return { ok: false, failure: { kind: 'serverError', status: response.status } };
    }
    try {
      return { ok: true, data: (await response.json()) as T };
    } catch (error) {
      return {
        ok: false,
        failure: {
          kind: 'invalidResponse',
          detail: error instanceof Error ? error.message : 'unparseable JSON body',
        },
      };
    }
  } catch {
    // AbortError = our timeout; TypeError = network failure (connection
    // refused, CORS, DNS). Both mean the same thing to the user: the server
    // is not reachable on this baseUrl.
    return { ok: false, failure: { kind: 'unreachable', baseUrl: config.baseUrl } };
  } finally {
    clearTimeout(timer);
  }
}

/** `POST /v1/notes` — the server composes the note and dedupes. */
export function createNote(
  config: ApiClientConfig,
  payload: CaptureRequest,
): Promise<ApiResult<CaptureResult>> {
  return request<CaptureResult>(config, 'POST', '/v1/notes', { body: payload, auth: true });
}

/** `GET /v1/health` — no token; tells the panel what is wrong. */
export function health(config: ApiClientConfig): Promise<ApiResult<HealthInfo>> {
  return request<HealthInfo>(config, 'GET', '/v1/health', { auth: false });
}

/** `GET /v1/notes?q=&limit=` — recall; wired into the sidepanel by the recall PR. */
export function searchNotes(
  config: ApiClientConfig,
  query: string,
  limit = 20,
): Promise<ApiResult<NoteListItem[]>> {
  return request<NoteListItem[]>(config, 'GET', '/v1/notes', {
    query: { q: query, limit: String(limit) },
    auth: true,
  });
}
