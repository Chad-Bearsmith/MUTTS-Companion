import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: '../tests/browser',
  outputDir: '../test-results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 360, height: 800 },
    launchOptions: { executablePath: process.env.MUTTS_CHROMIUM_PATH },
  },
  webServer: {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    command: 'npm run preview -- --bypass-lock --strictPort --host 127.0.0.1 --port 4173',
    url: baseURL,
  },
})
