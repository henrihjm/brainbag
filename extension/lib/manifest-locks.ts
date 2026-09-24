/**
 * The locked privacy surface of the extension — the single source of truth for
 * what the browser is allowed to do. Both `wxt.config.ts` (which composes the
 * real manifest) and `tests/manifest-lock.test.ts` import this module, so a
 * permission added in code without being part of this list fails the test
 * suite locally and the CI manifest-assertion job later.
 *
 * Spec: brainbag extension v1 (art_1yeXNszv), decision D4 — the privacy
 * posture is architectural, not a policy page. Never present:
 * `<all_urls>`, `tabs`, `history`, `cookies`, any non-loopback host.
 */

export const REQUIRED_PERMISSIONS = [
  'activeTab',
  'scripting',
  'storage',
  'sidePanel',
] as const;

/** Loopback only — the local API. No remote hosts, ever. */
export const ALLOWED_HOST_PATTERNS = ['http://127.0.0.1:7741/*'] as const;

/**
 * Patterns that must never appear in the built manifest. CI asserts the BUILT
 * manifest against this list; the unit test asserts the lock module itself.
 */
export const FORBIDDEN_PERMISSIONS = [
  'tabs',
  'history',
  'cookies',
  'webNavigation',
  'webRequest',
  'declarativeNetRequest',
  'bookmarks',
  'downloads',
  'nativeMessaging',
] as const;

export const FORBIDDEN_HOST_PATTERNS = ['<all_urls>', 'http://*/*', 'https://*/*'] as const;

export type Permission = (typeof REQUIRED_PERMISSIONS)[number];
export type HostPattern = (typeof ALLOWED_HOST_PATTERNS)[number];

/** Default loopback address of the local API (spec D6: default port 7741). */
export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:7741';
