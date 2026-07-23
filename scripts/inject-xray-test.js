#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const mcpConfigPath = path.join(rootDir, '.vscode', 'mcp.json');

const { setConfig } = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'config'));
const { createTest } = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'modules', 'tests'));
const {
  getTestStepsFlow,
  addTestStepsFlow,
} = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'application', 'flows'));

function printJson(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function fail(message, details, exitCode = 1) {
  printJson({ ok: false, error: message, ...(details ? { details } : {}) });
  process.exit(exitCode);
}

function parseArgs(argv) {
  const args = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;

    const key = token.slice(2);
    const next = argv[i + 1];

    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = 'true';
    }
  }

  return args;
}

function isTruthyFlag(value) {
  if (value === undefined) return false;
  const normalized = String(value).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function requireFile(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`${label} not found`, { filePath });
  }

  return fs.readFileSync(filePath, 'utf8');
}

function loadMcpEnv() {
  const raw = requireFile(mcpConfigPath, 'MCP config file');
  let parsed;

  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    fail('Invalid JSON in MCP config', { file: mcpConfigPath, message: String(error) });
  }

  const env = parsed?.servers?.['jira-xray-tools']?.env;
  if (!env || typeof env !== 'object') {
    fail('Missing servers.jira-xray-tools.env in MCP config', { file: mcpConfigPath });
  }

  const required = [
    'JIRA_BASE_URL',
    'JIRA_EMAIL',
    'JIRA_API_TOKEN',
    'JIRA_PROJECT_KEY',
    'XRAY_CLIENT_ID',
    'XRAY_CLIENT_SECRET',
  ];

  const missing = required.filter((key) => {
    const value = env[key];
    return typeof value !== 'string' || value.trim().length === 0;
  });

  if (missing.length > 0) {
    fail('Missing required MCP env values', { missing, file: mcpConfigPath });
  }

  return {
    jira: {
      baseUrl: String(env.JIRA_BASE_URL).replace(/\/$/, ''),
      email: String(env.JIRA_EMAIL),
      apiToken: String(env.JIRA_API_TOKEN),
      projectKey: String(env.JIRA_PROJECT_KEY),
    },
    xray: {
      clientId: String(env.XRAY_CLIENT_ID),
      clientSecret: String(env.XRAY_CLIENT_SECRET),
      baseUrl: 'https://xray.cloud.getxray.app',
    },
  };
}

function normalizeDescription(artifact) {
  const chunks = [];

  if (typeof artifact.description === 'string' && artifact.description.trim().length > 0) {
    chunks.push(artifact.description.trim());
  }

  if (Array.isArray(artifact.preconditions) && artifact.preconditions.length > 0) {
    chunks.push(
      `Preconditions:\n${artifact.preconditions
        .map((item, index) => `${index + 1}. ${String(item)}`)
        .join('\n')}`
    );
  }

  if (artifact.testData) {
    const formatted = Array.isArray(artifact.testData)
      ? artifact.testData
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const name = item.name ? String(item.name) : undefined;
            const value = item.value ? String(item.value) : undefined;
            if (!name) return null;
            return `${name}: ${value ?? ''}`.trim();
          })
          .filter(Boolean)
      : Object.entries(artifact.testData)
          .map(([name, val]) => {
            if (!val || typeof val !== 'object') return `${name}`;
            const source = val.source ? String(val.source) : 'n/a';
            const envVar = val.envVar ? String(val.envVar) : 'n/a';
            const placeholder = val.placeholder ? String(val.placeholder) : '';
            return `${name}: source=${source}, env=${envVar}, placeholder=${placeholder}`;
          })
          .filter(Boolean);

    if (formatted.length > 0) {
      chunks.push(`Test data:\n${formatted.map((line) => `- ${line}`).join('\n')}`);
    }
  }

  return chunks.join('\n\n');
}

function normalizeSteps(rawSteps) {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    fail('Artifact must contain a non-empty steps array');
  }

  const steps = rawSteps.map((step, index) => {
    if (!step || typeof step !== 'object') {
      fail('Invalid step object', { index });
    }

    const action = typeof step.action === 'string' ? step.action.trim() : '';
    if (!action) {
      fail('Step action is required', { index });
    }

    const data = typeof step.data === 'string' ? step.data : undefined;
    const result = typeof step.result === 'string'
      ? step.result
      : typeof step.expected === 'string'
      ? step.expected
      : typeof step.expectedResult === 'string'
      ? step.expectedResult
      : undefined;

    return {
      action,
      ...(data !== undefined ? { data } : {}),
      ...(result !== undefined ? { result } : {}),
    };
  });

  return steps;
}

function loadArtifact(filePath) {
  const absolutePath = path.resolve(rootDir, filePath);
  const raw = requireFile(absolutePath, 'Artifact file');

  let artifact;
  try {
    artifact = JSON.parse(raw);
  } catch (error) {
    fail('Invalid JSON in artifact', { file: absolutePath, message: String(error) });
  }

  if (!artifact || typeof artifact !== 'object') {
    fail('Artifact must be a JSON object', { file: absolutePath });
  }

  const allowedOperations = new Set(['createxraytest', 'create_xray_test']);
  const op = String(artifact.operation ?? '').trim();
  if (op.length === 0) {
    // Backward compatibility: accept artifacts without explicit operation
    // and treat them as a create-xray-test operation.
  } else if (!allowedOperations.has(op)) {
    fail('Unsupported artifact operation', {
      expected: Array.from(allowedOperations),
      received: artifact.operation,
    });
  }

  if (typeof artifact.summary !== 'string' || artifact.summary.trim().length === 0) {
    fail('Artifact summary is required', { file: absolutePath });
  }

  const steps = normalizeSteps(artifact.steps);

  return {
    absolutePath,
    summary: artifact.summary.trim(),
    description: normalizeDescription(artifact),
    projectKey:
      typeof artifact.projectKey === 'string' && artifact.projectKey.trim().length > 0
        ? artifact.projectKey.trim()
        : undefined,
    steps,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const artifactPath = args.file;
  const strictStepCount = isTruthyFlag(args['strict-step-count']);

  if (!artifactPath) {
    fail('Missing required argument --file <artifactPath>');
  }

  const runtimeConfig = loadMcpEnv();
  setConfig(runtimeConfig);

  const artifact = loadArtifact(artifactPath);

  try {
    const created = await createTest({
      summary: artifact.summary,
      description: artifact.description,
      projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
      steps: artifact.steps,
    });

    const issueKey = created?.key;
    const issueId = created?.id;

    if (!issueKey || !issueId) {
      fail('Xray createTest returned incomplete issue identifiers', { created });
    }

    let verification = await getTestStepsFlow({ issueIdOrKey: issueKey });
    let stepCount = Array.isArray(verification?.steps) ? verification.steps.length : 0;

    // Safety net: if Xray creates the issue but does not persist steps,
    // add them explicitly then verify again.
    if (stepCount === 0 && artifact.steps.length > 0) {
      await addTestStepsFlow({ issueIdOrKey: issueKey, steps: artifact.steps });
      verification = await getTestStepsFlow({ issueIdOrKey: issueKey });
      stepCount = Array.isArray(verification?.steps) ? verification.steps.length : 0;
    }

    if (stepCount === 0 && artifact.steps.length > 0) {
      fail('Test created but no steps persisted in Xray', {
        issueKey,
        artifactStepCount: artifact.steps.length,
      });
    }

    if (strictStepCount && stepCount !== artifact.steps.length) {
      fail('Step count mismatch in strict mode', {
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
      });
    }

    const payload = {
      ok: true,
      issueKey,
      issueId,
      issueBrowseUrl: `${runtimeConfig.jira.baseUrl}/browse/${issueKey}`,
      stepCount,
      artifactStepCount: artifact.steps.length,
      strictStepCount,
      artifactPath: artifact.absolutePath,
    };

    printJson(payload);
  } catch (error) {
    fail('Failed to inject Xray test', {
      message: error instanceof Error ? error.message : String(error),
      artifactPath,
    });
  }
}

main();
