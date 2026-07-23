#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const mcpConfigPath = path.join(rootDir, '.vscode', 'mcp.json');
const logsDir = path.join(rootDir, '.agent-tmp', 'logs');

const { setConfig } = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'config'));
const { createTest } = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'modules', 'tests'));
const {
  getTestStepsFlow,
  addTestStepsFlow,
} = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'application', 'flows'));

function printJson(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function timestampCompact() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function sanitizeFilePart(value) {
  return String(value || 'unknown').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

function maskSecrets(value) {
  if (Array.isArray(value)) {
    return value.map(maskSecrets);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const secretKeys = new Set([
    'apiToken', 'clientSecret', 'clientId', 'authorization', 'auth', 'token', 'password',
    'JIRA_API_TOKEN', 'XRAY_CLIENT_SECRET', 'XRAY_CLIENT_ID'
  ]);
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (secretKeys.has(key)) {
      out[key] = typeof val === 'string' && val.length > 4 ? `${val.slice(0, 2)}***${val.slice(-2)}` : '***';
    } else if (val && typeof val === 'object') {
      out[key] = maskSecrets(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function createLogger(context = {}) {
  ensureDir(logsDir);
  const baseName = [
    'inject-xray-test',
    sanitizeFilePart(context.projectKey || 'project'),
    sanitizeFilePart(context.summary || 'artifact'),
    timestampCompact(),
  ].join('__');
  const logPath = path.join(logsDir, `${baseName}.log.json`);
  const log = {
    startedAt: new Date().toISOString(),
    script: 'inject-xray-test.js',
    context,
    events: [],
  };

  function flush() {
    fs.writeFileSync(logPath, `${JSON.stringify(log, null, 2)}\n`, 'utf8');
  }

  function addEvent(type, payload) {
    log.events.push({ at: new Date().toISOString(), type, payload: maskSecrets(payload) });
    flush();
  }

  function finalize(status, payload) {
    log.finishedAt = new Date().toISOString();
    log.status = status;
    if (payload !== undefined) {
      log.result = maskSecrets(payload);
    }
    flush();
  }

  flush();
  return { logPath, addEvent, finalize };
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
    'JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'JIRA_PROJECT_KEY', 'XRAY_CLIENT_ID', 'XRAY_CLIENT_SECRET',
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
    chunks.push(`Preconditions:\n${artifact.preconditions.map((item, index) => `${index + 1}. ${String(item)}`).join('\n')}`);
  }

  const testData = artifact.testData ?? artifact.test_data;
  if (testData) {
    const formatted = Array.isArray(testData)
      ? testData
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const name = item.name ? String(item.name) : item.field ? String(item.field) : undefined;
            const value = item.value !== undefined ? String(item.value) : undefined;
            if (!name) return null;
            return `${name}: ${value ?? ''}`.trim();
          })
          .filter(Boolean)
      : Object.entries(testData)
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

  return rawSteps.map((step, index) => {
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
  if (op.length > 0 && !allowedOperations.has(op)) {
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
    rawArtifact: artifact,
    summary: artifact.summary.trim(),
    description: normalizeDescription(artifact),
    projectKey: typeof artifact.projectKey === 'string' && artifact.projectKey.trim().length > 0 ? artifact.projectKey.trim() : undefined,
    steps,
  };
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function readBackWithRetry(issueKey, logger, attempts = 3, delayMs = 1200) {
  let lastVerification;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    lastVerification = await getTestStepsFlow({ issueIdOrKey: issueKey });
    const stepCount = Array.isArray(lastVerification?.steps) ? lastVerification.steps.length : 0;
    logger.addEvent('read_back_response', { attempt, issueKey, stepCount, payload: lastVerification });
    if (stepCount > 0 || attempt === attempts) {
      return lastVerification;
    }
    await sleep(delayMs);
  }
  return lastVerification;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const artifactPath = args.file;
  const strictStepCount = args['strict-step-count'] === undefined ? true : isTruthyFlag(args['strict-step-count']);

  if (!artifactPath) {
    fail('Missing required argument --file <artifactPath>');
  }

  const runtimeConfig = loadMcpEnv();
  setConfig(runtimeConfig);
  const artifact = loadArtifact(artifactPath);

  const logger = createLogger({
    artifactPath: artifact.absolutePath,
    projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
    summary: artifact.summary,
    strictStepCount,
  });

  try {
    const createPayload = {
      summary: artifact.summary,
      description: artifact.description,
      projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
      steps: artifact.steps,
    };

    logger.addEvent('artifact_loaded', {
      rawArtifact: artifact.rawArtifact,
      normalizedArtifact: {
        summary: artifact.summary,
        description: artifact.description,
        projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
        steps: artifact.steps,
      },
    });

    logger.addEvent('create_request_payload', createPayload);
    const created = await createTest(createPayload);
    logger.addEvent('create_response', created);

    const issueKey = created?.key;
    const issueId = created?.id;

    if (!issueKey || !issueId) {
      logger.finalize('error', { reason: 'missing_issue_identifiers', created });
      fail('Xray createTest returned incomplete issue identifiers', { created, logPath: logger.logPath });
    }

    let verification = await readBackWithRetry(issueKey, logger, 3, 1200);
    let stepCount = Array.isArray(verification?.steps) ? verification.steps.length : 0;

    if (stepCount !== artifact.steps.length && artifact.steps.length > 0) {
      const addPayload = { issueIdOrKey: issueKey, steps: artifact.steps };
      logger.addEvent('add_steps_request_payload', addPayload);
      const addResponse = await addTestStepsFlow(addPayload);
      logger.addEvent('add_steps_response', addResponse);
      verification = await readBackWithRetry(issueKey, logger, 3, 1200);
      stepCount = Array.isArray(verification?.steps) ? verification.steps.length : 0;
    }

    if (artifact.steps.length > 0 && stepCount === 0) {
      logger.finalize('error', {
        reason: 'no_steps_persisted',
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        verification,
      });
      fail('Test created but no steps persisted in Xray', {
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        logPath: logger.logPath,
      });
    }

    if (strictStepCount && stepCount !== artifact.steps.length) {
      logger.finalize('error', {
        reason: 'step_count_mismatch',
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        verification,
      });
      fail('Step count mismatch in strict mode', {
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        logPath: logger.logPath,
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
      logPath: logger.logPath,
      readBackPayload: verification,
    };

    logger.finalize('success', payload);
    printJson(payload);
  } catch (error) {
    const details = {
      message: error instanceof Error ? error.message : String(error),
      artifactPath: artifact.absolutePath,
      logPath: logger.logPath,
    };
    logger.finalize('error', details);
    fail('Failed to inject Xray test', details);
  }
}

main();