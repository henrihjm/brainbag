import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    env: {
      // Route-handler tests go through the getDb() singleton; pin it to an
      // in-memory database so tests never touch ./data/pt.db.
      DATABASE_URL: ':memory:',
    },
  },
});
