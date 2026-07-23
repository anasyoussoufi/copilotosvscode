import { test, expect } from '@playwright/test';

function getRequiredEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.trim().length === 0) throw new Error(`Missing required environment variable: ${name}`);
  return v.trim();
}

const baseURL = process.env.ORANGEHRM_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL;

test('OrangeHRM login with valid credentials', async ({ page }) => {
  const ORANGEHRM_USERNAME = getRequiredEnv('ORANGEHRM_USERNAME');
  const ORANGEHRM_PASSWORD = getRequiredEnv('ORANGEHRM_PASSWORD');
  const DASHBOARD_INDICATOR = process.env.DASHBOARD_INDICATOR ?? 'Dashboard';

  await page.goto(baseURL ?? 'https://opensource-demo.orangehrmlive.com/web/index.php/auth/login');

  await expect(page.locator('input[name="username"], input#txtUsername')).toBeVisible();
  await expect(page.locator('input[name="password"], input#txtPassword')).toBeVisible();

  // Fill credentials
  await page.fill('input[name="username"], input#txtUsername', ORANGEHRM_USERNAME);
  await page.fill('input[name="password"], input#txtPassword', ORANGEHRM_PASSWORD);

  // Click login - supports both button text and input type
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.click('button:has-text("Login"), button[type="submit"], input[type="submit"]')
  ]);

  // Assert dashboard indicator visible
  await expect(page.locator(`text=${DASHBOARD_INDICATOR}`)).toBeVisible({ timeout: 10000 });
});
