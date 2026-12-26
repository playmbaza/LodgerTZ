import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:8091', launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {} },
  webServer: {
    command: 'npm run build && npm start',
    url: 'http://127.0.0.1:8091/api/health',
    env: { PORT: '8091', VITE_SUPABASE_URL: 'https://guest-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key-not-a-real-project' },
    reuseExistingServer: true
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }]
})
