import { defineConfig } from 'vitest/config';

// Аліаси @f2/* беруться з tsconfig.json (вихідні коди бібліотек, без попередньої збірки).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/**/index.ts', 'src/**/*.generated.ts', 'src/**/*.spec.ts'],
    },
  },
});
