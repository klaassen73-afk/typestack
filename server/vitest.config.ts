import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 15_000,
    hookTimeout: 30_000,
    // Integration tests assume the dev stack is up (typestack-server at :3001).
    // They use unique-per-run identifiers so they can run against the live dev DB.
    include: ['src/**/*.test.ts', 'src/__tests__/**/*.test.ts'],
  },
});
