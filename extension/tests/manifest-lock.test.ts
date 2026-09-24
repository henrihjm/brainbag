import { describe, expect, it } from 'vitest';
import {
  ALLOWED_HOST_PATTERNS,
  FORBIDDEN_HOST_PATTERNS,
  FORBIDDEN_PERMISSIONS,
  REQUIRED_PERMISSIONS,
} from '../lib/manifest-locks';

// Pins the locked privacy surface (spec D4). The built-manifest assertion in
// CI checks the compiled output; this checks the source of truth it composes.
const LOCKED_PERMISSIONS = ['activeTab', 'scripting', 'storage', 'sidePanel'];

describe('manifest lock (spec D4)', () => {
  it('allows exactly the locked permission set', () => {
    expect([...REQUIRED_PERMISSIONS].sort()).toEqual([...LOCKED_PERMISSIONS].sort());
  });

  it('allows only loopback host patterns', () => {
    expect(ALLOWED_HOST_PATTERNS.length).toBeGreaterThan(0);
    for (const pattern of ALLOWED_HOST_PATTERNS) {
      expect(pattern).toMatch(/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/\*$/);
      expect(FORBIDDEN_HOST_PATTERNS).not.toContain(pattern);
    }
  });

  it('never lists a forbidden permission as required', () => {
    for (const permission of REQUIRED_PERMISSIONS) {
      expect(FORBIDDEN_PERMISSIONS).not.toContain(permission);
    }
  });
});
