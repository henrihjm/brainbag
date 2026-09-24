#!/usr/bin/env node
/**
 * Asserts the BUILT manifests against the locked privacy surface (spec D4).
 * Fails the build on any regression: a new permission, a non-loopback host,
 * or a missing Firefox sidebar mapping. Run after `wxt build` for both
 * targets; CI runs this instead of trusting config review.
 */
import { readFileSync } from 'node:fs';

const REQUIRED_PERMISSIONS = ['activeTab', 'scripting', 'storage', 'sidePanel'];
const FORBIDDEN_PERMISSIONS = new Set(['<all_urls>', 'tabs', 'history', 'cookies']);
const LOOPBACK_HOST_PATTERN = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/\*$/;

let failed = false;
function fail(message) {
  failed = true;
  console.error(`✗ ${message}`);
}

function check(name, manifest, { isFirefox }) {
  const permissions = manifest.permissions ?? [];
  const permissionEntries = permissions.filter((p) => !p.includes('://'));
  // MV2 (Firefox) folds host patterns into `permissions`; MV3 (Chrome)
  // keeps them in `host_permissions`.
  const hostEntries = isFirefox
    ? permissions.filter((p) => p.includes('://'))
    : (manifest.host_permissions ?? []);

  for (const pattern of hostEntries) {
    if (!LOOPBACK_HOST_PATTERN.test(pattern)) {
      fail(`${name}: non-loopback host permission "${pattern}"`);
    }
  }

  for (const permission of permissionEntries) {
    if (FORBIDDEN_PERMISSIONS.has(permission)) {
      fail(`${name}: forbidden permission "${permission}"`);
    }
    if (isFirefox && permission === 'sidePanel') {
      fail(`${name}: sidePanel must map to sidebar_action on Firefox`);
    }
  }

  const required = isFirefox
    ? REQUIRED_PERMISSIONS.filter((p) => p !== 'sidePanel')
    : REQUIRED_PERMISSIONS;
  for (const permission of required) {
    if (!permissionEntries.includes(permission)) {
      fail(`${name}: required permission "${permission}" missing`);
    }
  }

  if (isFirefox) {
    if (!manifest.sidebar_action) fail(`${name}: missing sidebar_action mapping`);
    if (!manifest.browser_specific_settings?.gecko?.id) {
      fail(`${name}: missing browser_specific_settings.gecko.id`);
    }
  }

  console.log(
    `✓ ${name}: ${permissionEntries.join(', ')} | hosts: ${hostEntries.join(', ') || 'none'}` +
      (isFirefox ? ' | sidebar_action mapped' : ''),
  );
}

check('chrome-mv3', JSON.parse(readFileSync('.output/chrome-mv3/manifest.json', 'utf8')), {
  isFirefox: false,
});
check('firefox-mv2', JSON.parse(readFileSync('.output/firefox-mv2/manifest.json', 'utf8')), {
  isFirefox: true,
});
if (failed) process.exit(1);
