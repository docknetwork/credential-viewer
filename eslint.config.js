import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['.next/', 'coverage/', 'node_modules/', 'public/'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    files: ['tests/**'],
    languageOptions: { globals: { ...globals.vitest } },
  },
];
