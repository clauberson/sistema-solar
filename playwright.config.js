import { defineConfig, devices } from '@playwright/test';

// Deliberately not 5173: that is the dev server's default port, and this suite
// must never end up driving `npm run dev`.
const HOST = '127.0.0.1';
const PORT = 5174;
const BASE_URL = `http://${HOST}:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // The scene renders through SwiftShader (software rasterizer) in CI, which
  // is roughly an order of magnitude slower than a GPU. Timeouts are sized for
  // that, not for how the app performs on real hardware.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The html reporter is what actually creates playwright-report/, which the
  // CI job uploads on failure; without it that upload would find nothing.
  // open:'never' keeps it from trying to launch a browser on the runner.
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      // WebGL in headless Chromium needs an explicit software GL backend;
      // without these the canvas silently fails to acquire a context.
      args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader']
    }
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // preview = build + start, so the smoke test always exercises the
    // production bundle actually served to users rather than the dev server.
    command: 'npm run preview',
    url: BASE_URL,
    // Never reuse a server this config did not start. Reusing whatever happens
    // to answer on the port would let the suite silently pass against a dev
    // (Vite middleware) server, defeating the point of testing the build.
    reuseExistingServer: false,
    // Passed through the environment rather than left to the script: `start`
    // runs node with --env-file-if-exists=.env, and a developer's .env may set
    // PORT/HOST. Node does not let an env file override a variable that is
    // already set, so these win and the server always lands where Playwright
    // is polling.
    env: { PORT: String(PORT), HOST, NODE_ENV: 'production' },
    timeout: 120_000
  }
});
