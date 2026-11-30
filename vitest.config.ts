import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    // Each API test app boots its own database (in-process PGlite, or a throwaway database on
    // real PostgreSQL), migrates and seeds it. With many files in parallel on a laptop that
    // can take several seconds, so give setup and tests room.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
