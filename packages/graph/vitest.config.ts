import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Node-runtime package: the CLI and store run against the filesystem,
    // not a browser — no jsdom here.
    environment: 'node',
  },
})
