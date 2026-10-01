// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineConfig } from 'tsup'

// The bin entry gets its shebang via the banner; both outputs are fully
// bundled ESM so the package runs on a bare `node dist/bin.js`.
export default defineConfig({
  entry: { bin: 'src/bin.ts', index: 'src/index.ts' },
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  banner: { js: '#!/usr/bin/env node' },
  dts: true,
  sourcemap: true,
  clean: true,
})
