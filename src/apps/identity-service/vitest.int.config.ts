import { defineConfig } from 'vitest/config';

// Інтеграційні тести: застосунок повністю + PostgreSQL у Testcontainers (потрібен Docker).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['test/**/*.int.spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
