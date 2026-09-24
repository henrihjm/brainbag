// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mergeConfig, defineConfig } from 'vitest/config'
import viteConfig from './vite.config'

// The root toolchain owns the Tauri desktop app (src/); the Next.js web app
// in apps/web/ runs its own toolchain (see apps/web/vitest.config.ts).
// Pin the include glob to src/ so `vitest run` at the root ignores apps/web.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    },
  }),
)
