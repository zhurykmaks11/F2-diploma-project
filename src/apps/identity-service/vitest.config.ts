import { defineConfig } from 'vitest/config';

// Unit-тести (домен і use cases з in-memory портами). Аліаси @f2/* — з tsconfig.json.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/**/testing/**', 'src/main.ts', 'src/**/migrations/**'],
    },
  },
});
