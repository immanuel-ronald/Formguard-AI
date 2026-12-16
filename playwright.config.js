import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 60000, workers: 1, reporter: 'list',
  webServer: { command: (process.platform === 'win32' ? 'python' : 'python3') + ' -m http.server 8080 --directory testsite', port: 8080, reuseExistingServer: true },
  use: { baseURL: 'http://localhost:8080' }
});
