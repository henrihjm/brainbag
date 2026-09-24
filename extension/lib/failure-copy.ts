/**
 * User-facing copy for each API failure class (spec's failure-state table).
 * Pure and dependency-free so tests can pin every message; each message names
 * its fix, per the "nothing stored silently" posture.
 */
import type { ApiFailure } from './api-client';

export function failureMessage(failure: ApiFailure): string {
  switch (failure.kind) {
    case 'unreachable':
      return `Can't reach the local API at ${failure.baseUrl} — start it, then retry.`;
    case 'refusedNonLoopback':
      return `API address ${failure.baseUrl} is not loopback — brainbag never talks to remote hosts.`;
    case 'unauthorized':
      return 'Token rejected — paste it from ~/.brainbag/local-api-token.';
    case 'serverError':
      return `brainbag couldn't save this capture (HTTP ${failure.status}).`;
    case 'invalidResponse':
      return `Unexpected response from the local API (${failure.detail}).`;
  }
}
