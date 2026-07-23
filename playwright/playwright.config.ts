import { defineConfig, devices } from '@playwright/test';

type TraceModeEnv =
  | 'off'
  | 'on'
  | 'retain-on-failure'
  | 'on-first-retry'
  | 'on-all-retries'
  | 'retain-on-first-failure'
  | 'retry-with-trace';

type ScreenshotModeEnv = 'off' | 'on' | 'only-on-failure';

type VideoModeEnv = 'off' | 'on' | 'retain-on-failure' | 'on-first-retry' | 'retry-with-video';

const traceMode = (process.env.PLAYWRIGHT_TRACE_MODE as TraceModeEnv | undefined) ?? 'on-first-retry';
const screenshotMode =
  (process.env.PLAYWRIGHT_SCREENSHOT_MODE as ScreenshotModeEnv | undefined) ?? 'only-on-failure';
const videoMode = (process.env.PLAYWRIGHT_VIDEO_MODE as VideoModeEnv | undefined) ?? 'retain-on-failure';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.PLAYWRIGHT_REPORT_PATH
    ? [['html'], ['json', { outputFile: process.env.PLAYWRIGHT_REPORT_PATH }]]
    : 'html',
  use: {
    baseURL: process.env.ORANGEHRM_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL,
    headless: process.env.PLAYWRIGHT_HEADLESS === 'true',
    trace: traceMode,
    screenshot: screenshotMode,
    video: videoMode,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});