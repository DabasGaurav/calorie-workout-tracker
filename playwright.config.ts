import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e', workers: 1, timeout: 60_000, expect: { timeout: 10_000 }, reporter: 'list',
  use: { baseURL: 'http://localhost:5173', launchOptions: { executablePath: process.env.CHROME_PATH || undefined }, timezoneId: 'Asia/Kolkata', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run demo', url: 'http://localhost:5173', reuseExistingServer: false, timeout: 60_000 },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' } }],
})
