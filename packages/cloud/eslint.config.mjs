import { FlatCompat } from '@eslint/eslintrc';
import js from '@eslint/js';

const compat = new FlatCompat({ recommendedConfig: js.configs.recommended });

export default [
  { ignores: ['dist/**', 'node_modules/**', '.wrangler/**', '*.config.*', 'worker-configuration.d.ts'] },
  ...compat.config({
    extends: ['eslint:recommended', 'prettier'],
    parser: '@typescript-eslint/parser',
    env: { browser: true, es2022: true },
    // TypeScript already checks names, including the generated Workers runtime globals.
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off', 'no-nested-ternary': 'error', 'max-depth': ['error', 3] },
  }),
  { files: ['src/**/*.ts'] },
];
