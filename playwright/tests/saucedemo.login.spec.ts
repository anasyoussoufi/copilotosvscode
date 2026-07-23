import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const BASE_URL = process.env.BASE_URL || 'https://www.saucedemo.com';
const USERNAME = process.env.SAUCE_USERNAME || 'standard_user';
const PASSWORD = process.env.SAUCE_PASSWORD || 'secret_sauce';
const OUT_DIR = process.env.OUT_DIR || '.agent-tmp/screenshots';

test.describe('SauceDemo — Connexion utilisateur standard', () => {
  test.beforeAll(() => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  });

  test('standard user can login and see inventory', async ({ page }, testInfo) => {
    const ts = Date.now();
    const shotName = `saucedemo-login-${ts}.png`;
    const shotPath = path.join(OUT_DIR, shotName);

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.fill('#user-name', USERNAME);
    await page.fill('#password', PASSWORD);
    await page.click('#login-button');

    // wait for navigation to inventory
    await page.waitForURL(/.*inventory/, { timeout: 5000 });

    // verify a product element exists
    const product = page.locator('.inventory_item, .inventory_list');
    await expect(product.first()).toBeVisible();

    // capture screenshot to agent tmp
    await page.screenshot({ path: shotPath, fullPage: true });

    testInfo.attachments.push({ name: 'screenshot', path: shotPath, contentType: 'image/png' } as any);
  });
});
