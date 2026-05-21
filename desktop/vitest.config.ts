import { defineConfig } from 'vitest/config';

// Desktop tests only cover the pieces that don't require Electron's runtime —
// the bridge JSON parser, in particular. Running Electron itself needs a Mac
// with a display and is out of scope for `npm test`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
    testTimeout: 5_000,
  },
});
