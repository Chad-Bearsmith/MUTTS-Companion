import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['**/dist/', '**/test-results/', '**/playwright-report/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['apps/companion/src/**/*.tsx'],
    ...reactHooks.configs.flat.recommended,
  },
  {
    files: ['apps/foundry/src/system.js'],
    languageOptions: { globals: { document: 'readonly', Option: 'readonly', TextDecoder: 'readonly', Blob: 'readonly',
      URL: 'readonly', setTimeout: 'readonly', crypto: 'readonly' } },
  },
  {
    files: ['apps/foundry/package.mjs'],
    languageOptions: { globals: { console: 'readonly' } },
  },
  {
    files: ['apps/companion/src/service-worker.js'],
    languageOptions: {
      globals: { self: 'readonly', caches: 'readonly', Request: 'readonly', URL: 'readonly', fetch: 'readonly' },
    },
  },
)
