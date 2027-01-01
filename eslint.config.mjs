// ESLint (flat config). Правило залежностей Clean Architecture (Розділ 2.3.2):
// domain/ не залежить ні від чого; application/ — лише від domain/.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

const forbidOuterLayers = (layers, extra = []) => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        ...layers.map((layer) => ({
          group: [`**/${layer}`, `**/${layer}/**`],
          message: `Порушення правила залежностей: шар не може імпортувати ${layer}/ (Розділ 2.3.2).`,
        })),
        ...extra,
      ],
    },
  ],
});

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/vitest.config.ts', '**/coverage/**', '**/node_modules/**', 'docs/**', '**/*.generated.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
      // Типи параметрів конструктора потрібні Nest DI у runtime (emitDecoratorMetadata),
      // тому правило consistent-type-imports має знати про метадані декораторів.
      parserOptions: { emitDecoratorMetadata: true, experimentalDecorators: true },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': 'error',
    },
  },
  {
    files: ['**/domain/**/*.ts'],
    rules: forbidOuterLayers(
      ['application', 'infrastructure', 'api'],
      [
        {
          group: ['@nestjs/*', 'typeorm', '@confluentinc/*', 'ioredis', 'express'],
          message: 'Домен — чистий TypeScript без фреймворків (Розділ 2.3.2).',
        },
      ],
    ),
  },
  {
    files: ['**/application/**/*.ts'],
    rules: forbidOuterLayers(['infrastructure', 'api']),
  },
  {
    files: ['**/*.spec.ts', '**/*.test.ts', '**/test/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
