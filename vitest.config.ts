import { defineConfig } from 'vitest/config';

// Runner basis for later task verification. `npm test` is a single non-watch run.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'web/src/**/*.test.ts'],
    passWithNoTests: true,
  },
});
