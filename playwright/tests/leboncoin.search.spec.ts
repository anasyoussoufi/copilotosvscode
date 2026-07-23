import path from 'path';
import fs from 'fs';
import { test, expect } from '@playwright/test';

const DEFAULT_ARTIFACT_DIR = path.resolve(process.cwd(), '..', '.agent-tmp', `playwright-artifact-leboncoin-honda-crv-2009-${Date.now()}`);

test('Recherche voiture honda crv 2009', async ({ page, context }, testInfo) => {
  const artifactDirEnv = process.env.ARTIFACT_DIR || '';
  const artifactDir = artifactDirEnv
    ? path.resolve(process.cwd(), '..', artifactDirEnv)
    : DEFAULT_ARTIFACT_DIR;
  const screenshotsDir = path.join(artifactDir, 'screenshots');
  const tracesDir = path.join(artifactDir, 'traces');
  fs.mkdirSync(screenshotsDir, { recursive: true });
  fs.mkdirSync(tracesDir, { recursive: true });

  await context.tracing.start({ screenshots: true, snapshots: true });

  // Step 1: open homepage
  await page.goto('https://www.leboncoin.fr/');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(screenshotsDir, 'step-01-home.png'), fullPage: false });

  // Step 2: perform search via direct query (more robust)
  const queryUrl = 'https://www.leboncoin.fr/recherche?text=honda%20crv%202009';
  await page.goto(queryUrl);
  await page.waitForSelector('a[href*="/annonces/"]', { timeout: 15000 });
  await page.screenshot({ path: path.join(screenshotsDir, 'step-02-results.png'), fullPage: false });

  // Step 3: open first result if available
  const firstAd = page.locator('a[href*="/annonces/"]').first();
  if (await firstAd.count() > 0) {
    await firstAd.click();
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: path.join(screenshotsDir, 'step-03-ad.png'), fullPage: false });
  }

  // Stop tracing and save
  const tracePath = path.join(tracesDir, 'trace.zip');
  await context.tracing.stop({ path: tracePath });

  // Basic assertion
  const bodyText = await page.content();
  expect(bodyText.toLowerCase()).toContain('honda');
});

