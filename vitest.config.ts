import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: process.env.VITEST_CACHE_DIR || undefined,
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
