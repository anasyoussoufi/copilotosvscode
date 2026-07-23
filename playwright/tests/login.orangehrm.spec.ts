import { test, expect } from '@playwright/test';

// Configuration via environment variables (preferred). Do NOT commit secrets.
// Example (macOS / Linux):
//   export BASE_URL="https://your-orangehrm.example"
//   export TEST_USERNAME="your_user"
//   export TEST_PASSWORD="your_password"
// Or use a .env.test file and load it in your CI (do not commit .env.test with real secrets).

const BASE_URL = process.env.BASE_URL || 'http://example.com';
const TEST_USERNAME = process.env.TEST_USERNAME || 'CHANGE_ME_USERNAME';
const TEST_PASSWORD = process.env.TEST_PASSWORD || 'CHANGE_ME_PASSWORD';
const INVALID_PASSWORD = 'invalid_password_for_negative_test';

test.describe('OrangeHRM Login', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL);
  });

  test('successful login redirects to dashboard and shows Welcome', async ({ page }, testInfo) => {
    try {
      // Common selectors are used; adjust if your OrangeHRM installation differs.
      await page.fill('input[name="username"], #txtUsername, input#txtUsername', TEST_USERNAME);
      await page.fill('input[name="password"], #txtPassword, input#txtPassword', TEST_PASSWORD);

      await Promise.all([
        page.click('button[type="submit"], #btnLogin, button#btnLogin'),
        page.waitForNavigation({ waitUntil: 'networkidle' }).catch(() => {}),
      ]);

      // Assert URL contains dashboard path (tolerant regex to match common OrangeHRM routes)
      await expect(page).toHaveURL(/dashboard|index\.php\/dashboard|pim\/dashboard/);

      // Assert a 'Welcome' text is visible on the post-login page
      await expect(page.locator('text=Welcome').first()).toBeVisible();
    } catch (err) {
      // On failure, save a screenshot into playwright-report and rethrow
      await page.screenshot({ path: `playwright-report/${testInfo.title.replace(/\\s+/g, '_')}.png`, fullPage: true });
      throw err;
    }
  });

  test('invalid credentials show an error message', async ({ page }, testInfo) => {
    try {
      await page.fill('input[name="username"], #txtUsername, input#txtUsername', TEST_USERNAME);
      await page.fill('input[name="password"], #txtPassword, input#txtPassword', INVALID_PASSWORD);

      await Promise.all([
        page.click('button[type="submit"], #btnLogin, button#btnLogin'),
        page.waitForTimeout(500),
      ]);

      // Look for common error message containers or text. Adjust selector if needed.
      const errorLocator = page.locator('.oxd-alert, .alert, .error, .message, text=Invalid|text=invalid|text=Incorrect');
      await expect(errorLocator.first()).toBeVisible({ timeout: 5000 });
    } catch (err) {
      await page.screenshot({ path: `playwright-report/${testInfo.title.replace(/\\s+/g, '_')}.png`, fullPage: true });
      throw err;
    }
  });
});

