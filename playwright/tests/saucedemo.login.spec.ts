import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SauceDemoLoginPage } from '../pages/saucedemo-login.page';

type XrayStep = {
  action: string;
  data?: string;
  result?: string;
};

type XrayArtifact = {
  steps: XrayStep[];
};

type StepStatus = 'PASSED' | 'FAILED' | 'SKIPPED';

type StepManifest = {
  stepIndex: number;
  action: string;
  status: StepStatus;
  screenshotPath: string;
  actualResult: string;
  error: string | null;
};

function sanitizeForFileName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function loadArtifact(repoRoot: string): XrayArtifact {
  const artifactPath = process.env.XRAY_ARTIFACT_PATH;
  if (!artifactPath) {
    throw new Error('XRAY_ARTIFACT_PATH is required');
  }

  const absoluteArtifactPath = path.resolve(repoRoot, artifactPath);
  const raw = fs.readFileSync(absoluteArtifactPath, 'utf8');
  const parsed = JSON.parse(raw) as XrayArtifact;

  if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('Artifact steps are missing or empty');
  }

  return parsed;
}

function buildSummaryHtml(manifest: {
  issueKey: string;
  runAt: string;
  passed: number;
  failed: number;
  skipped: number;
  totalSteps: number;
  steps: StepManifest[];
}): string {
  const rows = manifest.steps
    .map(
      (step) =>
        `<tr><td>${step.stepIndex}</td><td>${step.action}</td><td>${step.status}</td><td>${step.actualResult}</td><td>${step.error ?? ''}</td><td>${step.screenshotPath}</td></tr>`
    )
    .join('');

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playwright Xray Run Summary</title></head>',
    '<body>',
    `<h1>Run Summary - ${manifest.issueKey}</h1>`,
    `<p>Run at: ${manifest.runAt}</p>`,
    `<p>Total: ${manifest.totalSteps} | Passed: ${manifest.passed} | Failed: ${manifest.failed} | Skipped: ${manifest.skipped}</p>`,
    '<table border="1" cellspacing="0" cellpadding="6">',
    '<thead><tr><th>#</th><th>Action</th><th>Status</th><th>Actual</th><th>Error</th><th>Screenshot</th></tr></thead>',
    `<tbody>${rows}</tbody>`,
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

test('AIM-239 - saucedemo login from manual Xray steps', async ({ page }) => {
  const issueKey = 'AIM-239';
  const repoRoot = path.resolve(__dirname, '..', '..');
  const slug = process.env.RUN_SLUG ?? `saucedemo-${Date.now()}`;
  const artifactDir = path.join(repoRoot, '.agent-tmp', `playwright-run-${slug}`);
  const archiveManifestPath = path.join(repoRoot, '.agent-tmp', `playwright-run-manifest-${slug}.json`);
  const runManifestPath = path.join(artifactDir, 'run-manifest.json');
  const runSummaryPath = path.join(artifactDir, 'run-summary.html');
  const artifact = loadArtifact(repoRoot);
  const loginPage = new SauceDemoLoginPage(page);
  const stepsOut: StepManifest[] = [];

  fs.mkdirSync(artifactDir, { recursive: true });

  let hasFailed = false;

  for (let index = 0; index < artifact.steps.length; index += 1) {
    const step = artifact.steps[index];
    const stepNumber = index + 1;
    const actionSlug = sanitizeForFileName(step.action || `step-${stepNumber}`) || `step-${stepNumber}`;
    const screenshotAbsolutePath = path.join(artifactDir, `step-${stepNumber}-${actionSlug}.png`);
    const screenshotRelativePath = path
      .relative(repoRoot, screenshotAbsolutePath)
      .replace(/\\/g, '/');

    if (hasFailed) {
      stepsOut.push({
        stepIndex: stepNumber,
        action: step.action,
        status: 'SKIPPED',
        screenshotPath: screenshotRelativePath,
        actualResult: '',
        error: 'Skipped because a previous step failed',
      });
      continue;
    }

    const actionText = `${step.action} ${step.data ?? ''}`.toLowerCase();
    if (actionText.includes('unknown') || actionText.includes('todoconfirm')) {
      await page.screenshot({ path: screenshotAbsolutePath, fullPage: true });
      stepsOut.push({
        stepIndex: stepNumber,
        action: step.action,
        status: 'SKIPPED',
        screenshotPath: screenshotRelativePath,
        actualResult: '',
        error: 'Blocked step content (UNKNOWN or TODOCONFIRM)',
      });
      continue;
    }

    try {
      switch (stepNumber) {
        case 1:
          await loginPage.openLoginPage();
          await loginPage.assertLoginPageIsVisible();
          break;
        case 2:
          await loginPage.fillUsername(step.data ?? '');
          await expect(loginPage.usernameInput).toHaveValue(step.data ?? '');
          break;
        case 3:
          await loginPage.fillPassword(step.data ?? '');
          await expect(loginPage.passwordInput).toHaveValue(step.data ?? '');
          break;
        case 4:
          await loginPage.clickLogin();
          await loginPage.assertNoLoginError();
          break;
        case 5:
          await loginPage.assertInventoryIsVisible();
          break;
        default:
          throw new Error(`Unsupported step index ${stepNumber}`);
      }

      await page.screenshot({ path: screenshotAbsolutePath, fullPage: true });
      stepsOut.push({
        stepIndex: stepNumber,
        action: step.action,
        status: 'PASSED',
        screenshotPath: screenshotRelativePath,
        actualResult: step.result ?? '',
        error: null,
      });
    } catch (error) {
      await page.screenshot({ path: screenshotAbsolutePath, fullPage: true });
      hasFailed = true;
      stepsOut.push({
        stepIndex: stepNumber,
        action: step.action,
        status: 'FAILED',
        screenshotPath: screenshotRelativePath,
        actualResult: '',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const passed = stepsOut.filter((step) => step.status === 'PASSED').length;
  const failed = stepsOut.filter((step) => step.status === 'FAILED').length;
  const skipped = stepsOut.filter((step) => step.status === 'SKIPPED').length;

  const manifest = {
    ok: failed === 0 && skipped === 0,
    issueKey,
    runAt: new Date().toISOString(),
    headless: process.env.PLAYWRIGHT_HEADLESS === 'true',
    steps: stepsOut,
    artifactDir: path.relative(repoRoot, artifactDir).replace(/\\/g, '/') + '/',
    totalSteps: stepsOut.length,
    passed,
    failed,
    skipped,
  };

  fs.writeFileSync(runManifestPath, JSON.stringify(manifest, null, 2));
  fs.writeFileSync(archiveManifestPath, JSON.stringify(manifest, null, 2));
  fs.writeFileSync(runSummaryPath, buildSummaryHtml({ ...manifest, issueKey }));

  expect(failed, 'One or more Xray steps failed').toBe(0);
  expect(skipped, 'One or more Xray steps were skipped').toBe(0);
});
