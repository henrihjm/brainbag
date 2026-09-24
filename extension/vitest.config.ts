import { defineConfig } from 'vitest/config';

// Extension unit tests: jsdom so the page extractor can run against fixture
// documents (the same function chrome.scripting injects into real tabs).
export default defineConfig({
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        // Base URL the extractor reports via location.href in tests.
        url: 'https://example.test/article',
      },
    },
    include: ['tests/**/*.test.ts'],
  },
});
