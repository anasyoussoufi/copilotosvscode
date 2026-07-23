#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const localEnvPath = path.join(rootDir, '.agent-tmp', 'jira-xray.env');

function loadKeyValueEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const result = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex < 1) continue;
    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const localRuntimeEnv = loadKeyValueEnv(localEnvPath);
const mcpConfigPath = path.join(rootDir, '.vscode', 'mcp.json');
const logsDir = path.join(rootDir, '.agent-tmp', 'logs');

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
  return String(value || 'unknown')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function maskSecrets(value) {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (!value || typeof value !== 'object') return value;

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
    'inject-xray-graphql',
    sanitizeFilePart(context.projectKey || 'project'),
    sanitizeFilePart(context.summary || 'artifact'),
    timestampCompact(),
  ].join('__');

  const logPath = path.join(logsDir, `${baseName}.log.json`);
  const log = {
    startedAt: new Date().toISOString(),
    script: 'inject-xray-graphql.js',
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
    if (payload !== undefined) log.result = maskSecrets(payload);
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
      baseUrl: 'https://xray.cloud.getxray.app/api/v2',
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
      ? testData.map((item) => {
          if (!item || typeof item !== 'object') return null;
          const name = item.name ? String(item.name) : item.field ? String(item.field) : undefined;
          const value = item.value !== undefined ? String(item.value) : undefined;
          if (!name) return null;
          return `${name}: ${value ?? ''}`.trim();
        }).filter(Boolean)
      : Object.entries(testData).map(([name, val]) => {
          if (!val || typeof val !== 'object') return `${name}`;
          const source = val.source ? String(val.source) : 'n/a';
          const envVar = val.envVar ? String(val.envVar) : 'n/a';
          const placeholder = val.placeholder ? String(val.placeholder) : '';
          return `${name}: source=${source}, env=${envVar}, placeholder=${placeholder}`;
        }).filter(Boolean);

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

    const data = typeof step.data === 'string' ? step.data : '';
    const result =
      typeof step.result === 'string' ? step.result :
      typeof step.expected === 'string' ? step.expected :
      typeof step.expectedResult === 'string' ? step.expectedResult : '';

    return { action, data, result };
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

  if (typeof artifact.summary !== 'string' || artifact.summary.trim().length === 0) {
    fail('Artifact summary is required', { file: absolutePath });
  }

  return {
    absolutePath,
    rawArtifact: artifact,
    summary: artifact.summary.trim(),
    description: normalizeDescription(artifact),
    projectKey: typeof artifact.projectKey === 'string' && artifact.projectKey.trim().length > 0
      ? artifact.projectKey.trim()
      : undefined,
    steps: normalizeSteps(artifact.steps),
  };
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    json,
  };
}

async function authenticateXray(runtimeConfig, logger) {
  const url = `${runtimeConfig.xray.baseUrl}/authenticate`;
  const body = {
    client_id: runtimeConfig.xray.clientId,
    client_secret: runtimeConfig.xray.clientSecret,
  };

  logger.addEvent('auth_request_payload', body);
  const response = await postJson(url, body);

  logger.addEvent('auth_response', response);

  if (!response.ok) {
    fail('Xray authentication failed', response);
  }

  const token = typeof response.json === 'string'
    ? response.json
    : typeof response.json?.token === 'string'
    ? response.json.token
    : typeof response.json?.raw === 'string'
    ? response.json.raw.replace(/^"|"$/g, '')
    : null;

  if (!token) {
    fail('Unable to extract Xray token', response);
  }

  return token;
}

async function graphqlRequest(token, query, variables, logger, eventPrefix) {
  const url = 'https://xray.cloud.getxray.app/api/v2/graphql';
  const payload = { query, variables };

  logger.addEvent(`${eventPrefix}_request_payload`, payload);

  const response = await postJson(
    url,
    payload,
    { Authorization: `Bearer ${token}` }
  );

  logger.addEvent(`${eventPrefix}_response`, response);

  if (!response.ok) {
    fail(`GraphQL request failed for ${eventPrefix}`, response);
  }

  if (response.json?.errors?.length) {
    fail(`GraphQL returned errors for ${eventPrefix}`, response.json);
  }

  return response.json?.data;
}

async function getTestByIssueId(token, issueId, logger, attemptLabel = 'read_back') {
  const query = `
    query GetTest($issueId: String!) {
      getTest(issueId: $issueId) {
        issueId
        testType {
          name
          kind
        }
        steps {
          id
          action
          data
          result
        }
        jira(fields: ["key"])
      }
    }
  `;

  return graphqlRequest(token, query, { issueId }, logger, attemptLabel);
}

async function readBackWithRetry(token, issueId, logger, attempts = 4, delayMs = 1500) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const data = await getTestByIssueId(token, issueId, logger, `read_back_${attempt}`);
    const test = data?.getTest;
    const stepCount = Array.isArray(test?.steps) ? test.steps.length : 0;
    logger.addEvent('read_back_summary', {
      attempt,
      issueId,
      stepCount,
      testType: test?.testType,
      jira: test?.jira,
    });

    last = data;
    if (stepCount > 0 || attempt === attempts) return data;
    await sleep(delayMs);
  }
  return last;
}

async function addStepsIndividually(token, issueId, steps, logger) {
  const mutation = `
    mutation AddTestStep($issueId: String!, $step: CreateStepInput!) {
      addTestStep(issueId: $issueId, step: $step) {
        id
        action
        data
        result
      }
    }
  `;

  const responses = [];
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const data = await graphqlRequest(
      token,
      mutation,
      { issueId, step },
      logger,
      `add_step_${index + 1}`
    );
    responses.push(data?.addTestStep ?? null);
  }
  return responses;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const artifactPath = args.file;

  if (!artifactPath) {
    fail('Missing required argument --file <artifactPath>');
  }

  const runtimeConfig = loadMcpEnv();
  const artifact = loadArtifact(artifactPath);

  const logger = createLogger({
    artifactPath: artifact.absolutePath,
    projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
    summary: artifact.summary,
    forcedTestType: 'Manual',
  });

  try {
    logger.addEvent('artifact_loaded', {
      rawArtifact: artifact.rawArtifact,
      normalizedArtifact: {
        summary: artifact.summary,
        description: artifact.description,
        projectKey: artifact.projectKey ?? runtimeConfig.jira.projectKey,
        steps: artifact.steps,
      },
    });

    const token = await authenticateXray(runtimeConfig, logger);

    const createMutation = `
      mutation CreateManualTest(
        $testType: UpdateTestTypeInput,
        $steps: [CreateStepInput],
        $jira: JSON!
      ) {
        createTest(
          testType: $testType,
          steps: $steps,
          jira: $jira
        ) {
          test {
            issueId
            testType {
              name
              kind
            }
            steps {
              id
              action
              data
              result
            }
            jira(fields: ["key"])
          }
          warnings
        }
      }
    `;

    const variables = {
      testType: { name: 'Manual' },
      steps: artifact.steps,
      jira: {
        fields: {
          summary: artifact.summary,
          description: artifact.description,
          project: { key: artifact.projectKey ?? runtimeConfig.jira.projectKey },
        },
      },
    };

    const createData = await graphqlRequest(token, createMutation, variables, logger, 'create_test');
    const createdTest = createData?.createTest?.test;
    const issueId = createdTest?.issueId;
    const issueKey = createdTest?.jira?.key;
    const createdType = createdTest?.testType?.name;

    if (!issueId || !issueKey) {
      logger.finalize('error', { reason: 'missing_identifiers', createData });
      fail('Xray createTest did not return issueId/key', { createData, logPath: logger.logPath });
    }

    if (createdType !== 'Manual') {
      logger.finalize('error', { reason: 'unexpected_test_type', createdType, issueId, issueKey });
      fail('Created test is not Manual', { createdType, issueId, issueKey, logPath: logger.logPath });
    }

    let readBack = await readBackWithRetry(token, issueId, logger, 4, 1500);
    let persistedSteps = readBack?.getTest?.steps ?? [];
    let stepCount = persistedSteps.length;

    if (stepCount !== artifact.steps.length) {
      const addResponses = await addStepsIndividually(token, issueId, artifact.steps, logger);
      logger.addEvent('add_steps_batch_summary', {
        issueId,
        addedCount: addResponses.filter(Boolean).length,
        requestedCount: artifact.steps.length,
      });

      readBack = await readBackWithRetry(token, issueId, logger, 4, 1500);
      persistedSteps = readBack?.getTest?.steps ?? [];
      stepCount = persistedSteps.length;
    }

    if (readBack?.getTest?.testType?.name !== 'Manual') {
      logger.finalize('error', {
        reason: 'readback_not_manual',
        issueId,
        issueKey,
        readBackType: readBack?.getTest?.testType,
      });
      fail('Read-back test type is not Manual', {
        issueId,
        issueKey,
        readBackType: readBack?.getTest?.testType,
        logPath: logger.logPath,
      });
    }

    if (stepCount !== artifact.steps.length) {
      logger.finalize('error', {
        reason: 'step_count_mismatch',
        issueId,
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        readBackPayload: readBack,
      });
      fail('Step count mismatch after direct GraphQL create/read/add flow', {
        issueId,
        issueKey,
        artifactStepCount: artifact.steps.length,
        persistedStepCount: stepCount,
        logPath: logger.logPath,
      });
    }

    const payload = {
      ok: true,
      issueId,
      issueKey,
      issueBrowseUrl: `${runtimeConfig.jira.baseUrl}/browse/${issueKey}`,
      forcedTestType: 'Manual',
      createdTestType: createdType,
      readBackTestType: readBack?.getTest?.testType?.name,
      artifactStepCount: artifact.steps.length,
      persistedStepCount: stepCount,
      artifactPath: artifact.absolutePath,
      logPath: logger.logPath,
      createWarnings: createData?.createTest?.warnings ?? [],
      readBackPayload: readBack,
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
    fail('Failed to inject Xray test via direct GraphQL', details);
  }
}

main();