import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'out/**',
      'dist/**',
      'release/**',
      'coverage/**',
      '.claude/**',
      '.landing-e2e/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // A leading underscore marks a name that is unused on purpose (a required parameter, a kept
  // helper)
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  // Main process, preload and tool configs run in Node.
  {
    files: [
      'src/main/**',
      'src/hook/**',
      'src/preload/**',
      'scripts/**',
      'tools/**',
      '*.config.{ts,mts,mjs}',
    ],
    languageOptions: { globals: globals.node },
  },

  // Page-side probes the e2e scripts read and evaluate inside the app window.
  {
    files: ['scripts/e2e/lib/alphaAudit.js'],
    languageOptions: { globals: globals.browser },
  },

  // The public landing page (site/)
  {
    files: ['site/js/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        VERSION: 'readonly',
        WINDOWS_URL: 'readonly',
        MAC_ARM_URL: 'readonly',
        MAC_INTEL_URL: 'readonly',
        WINDOWS_SHA256: 'readonly',
        MAC_ARM_SHA256: 'readonly',
      },
    },
  },
  {
    files: ['site/config.js'],
    languageOptions: { sourceType: 'script' },
    rules: { '@typescript-eslint/no-unused-vars': 'off', 'no-unused-vars': 'off' },
  },

  // renderer code runs in the browser and uses React.
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  { ...reactHooks.configs.flat['recommended-latest'], files: ['src/renderer/**/*.{ts,tsx}'] },

  // Must be last: turns off style rules that would fight with Prettier.
  prettier,
);
