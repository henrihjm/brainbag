import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';
import {
  ALLOWED_HOST_PATTERNS,
  REQUIRED_PERMISSIONS,
} from './lib/manifest-locks';

// The manifest composes its permission surface from lib/manifest-locks.ts —
// the locked privacy surface (spec D4). A permission or host added to the
// build without being in that module fails tests/manifest-lock.test.ts.
// Preact is wired through the vite preset so the recall sidepanel can build
// its UI on it in a later PR.
export default defineConfig({
  manifest: {
    name: 'brainbag',
    description:
      'Capture the web into your local knowledge store. Nothing leaves this machine.',
    permissions: [...REQUIRED_PERMISSIONS],
    host_permissions: [...ALLOWED_HOST_PATTERNS],
    action: {
      default_title: 'Save page to brainbag',
    },
    commands: {
      'capture-selection': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the current selection to brainbag',
      },
    },
  },
  vite: () => ({
    plugins: [preact()],
  }),
  // AMO's data-collection question is answered by PRIVACY.md: none. WXT's
  // warning is noise for a local-only extension.
  suppressWarnings: {
    firefoxDataCollection: true,
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser !== 'firefox') return;
      // Firefox MV2 has no sidePanel permission — the recall surface is
      // sidebar_action (spec: mapping asserted at build time, not assumed).
      manifest.permissions = (manifest.permissions ?? []).filter((p) => p !== 'sidePanel');
      manifest.sidebar_action = { default_title: 'brainbag recall' };
      manifest.browser_specific_settings = {
        gecko: { id: 'brainbag@brainbag.dev' },
      };
    },
  },
});
