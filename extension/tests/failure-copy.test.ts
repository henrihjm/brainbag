import { describe, expect, it } from 'vitest';
import { failureMessage } from '../lib/failure-copy';
import type { ApiFailure } from '../lib/api-client';

// Pins the spec's failure-state copy: every failure names its fix, and
// nothing is ever stored silently.
describe('failureMessage', () => {
  it('tells the user to start the server when unreachable', () => {
    const failure: ApiFailure = { kind: 'unreachable', baseUrl: 'http://127.0.0.1:7741' };
    expect(failureMessage(failure)).toBe(
      "Can't reach the local API at http://127.0.0.1:7741 — start it, then retry.",
    );
  });

  it('refuses to send data to a non-loopback address', () => {
    const failure: ApiFailure = { kind: 'refusedNonLoopback', baseUrl: 'https://evil.example' };
    const message = failureMessage(failure);
    expect(message).toContain('not loopback');
    expect(message).toContain('https://evil.example');
  });

  it('points at the token file on 401', () => {
    expect(failureMessage({ kind: 'unauthorized' })).toBe(
      'Token rejected — paste it from ~/.brainbag/local-api-token.',
    );
  });

  it('surfaces the HTTP status for server errors', () => {
    expect(failureMessage({ kind: 'serverError', status: 507 })).toBe(
      "brainbag couldn't save this capture (HTTP 507).",
    );
  });

  it('names the response problem for invalid payloads', () => {
    expect(failureMessage({ kind: 'invalidResponse', detail: 'unexpected token' })).toBe(
      'Unexpected response from the local API (unexpected token).',
    );
  });
});
