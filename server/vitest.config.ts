import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globals: false,
    // Mot DB test dung chung: cac file test phai chay TUAN TUU.
    fileParallelism: false,
    sequence: { concurrent: false },
    globalSetup: ['./test/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
