// Playwright: kiểm thử chức năng web chạy trong trình duyệt thật.
//   npm run test:e2e           (chạy toàn bộ)
//   npm run test:e2e:ui        (giao diện xem từng bước)
//   npm run test:e2e:report    (mở báo cáo HTML lần chạy gần nhất)
const { defineConfig, devices } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './e2e',
  timeout: 180000,
  expect: { timeout: 20000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]],
  outputDir: '../playwright-results',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'node e2e/serve.js', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 30000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
});
