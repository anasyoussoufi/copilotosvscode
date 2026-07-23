#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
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
const axios = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'node_modules', 'axios'));
const FormData = require(path.join(rootDir, '.mcp', 'jira-xray-tools', 'node_modules', 'form-data'));
const mcpConfigPath = path.join(rootDir, '.vscode', 'mcp.json');
const agentTmpDir = path.join(rootDir, '.agent-tmp');
const logsDir = path.join(agentTmpDir, 'logs');
const REQUIRED_ENV_KEYS = [
  'JIRA_BASE_URL',
  'JIRA_EMAIL',
  'JIRA_API_TOKEN',
  'JIRA_PROJECT_KEY',
  'XRAY_CLIENT_ID',
  'XRAY_CLIENT_SECRET',
];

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
    'inject-xray-test-execution-with-artefacts',
    sanitizeFilePart(context.project || 'project'),
    sanitizeFilePart(context.summary || 'execution'),
    timestampCompact(),
  ].join('__');

  const logPath = path.join(logsDir, `${baseName}.log.json`);
  const log = {
    startedAt: new Date().toISOString(),
    script: 'inject-xray-test-exection-with-artefacts.js',
    context,
    events: [],
  };

  function flush() {
    fs.writeFileSync(logPath, `${JSON.stringify(log, null, 2)}\n`, 'utf8');
  }

  function addEvent(type, payload) {
    log.events.push({
      at: new Date().toISOString(),
      type,
      payload: maskSecrets(payload),
    });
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
    throw new Error(`${label} not found: ${filePath}`);
  }
  return fs.readFileSync(filePath, 'utf8');
}

function tryParseJsonFromOutput(s) {
  if (!s) return null;
  const trimmed = String(s).trim();

  try {
    return JSON.parse(trimmed);
  } catch (_) {}

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(candidate);
    } catch (_) {}
  }
  return null;
}

function runCli(argsArray, logger, label, runtimeEnvFromMcp) {
  const cli = path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'cli.js');
  const command = ['node', cli, ...argsArray];

  logger.addEvent('cli_invocation', { label, command });

  const result = spawnSync('node', [cli, ...argsArray], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    env: {
      ...process.env,
      ...runtimeEnvFromMcp,
    },
  });

  const parsedJson = tryParseJsonFromOutput(result.stdout || '');
  const payload = {
    label,
    command,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    parsedJson,
  };

  logger.addEvent('cli_result', payload);

  return {
    ok: result.status === 0,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    raw: `${result.stdout || ''}${result.stderr || ''}`,
    json: parsedJson,
  };
}

function validateRequiredEnv(env) {
  const missing = REQUIRED_ENV_KEYS.filter((key) => {
    const value = env[key];
    return typeof value !== 'string' || value.trim() === '';
  });

  return {
    ok: missing.length === 0,
    missing,
    present: REQUIRED_ENV_KEYS.filter((key) => !missing.includes(key)),
  };
}

function buildJiraAuthHeader(env) {
  const credentials = `${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`;
  return `Basic ${Buffer.from(credentials).toString('base64')}`;
}

async function attachFilesToJiraIssue(issueKey, filePaths, runtimeEnv, logger) {
  const url = `${String(runtimeEnv.JIRA_BASE_URL).replace(/\/$/, '')}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`;
  const form = new FormData();

  for (const filePath of filePaths) {
    form.append('file', fs.createReadStream(filePath), path.basename(filePath));
  }

  logger.addEvent('jira_issue_attachment_request', {
    issueKey,
    fileCount: filePaths.length,
    files: filePaths,
  });

  const response = await axios.post(url, form, {
    headers: {
      ...form.getHeaders(),
      Authorization: buildJiraAuthHeader(runtimeEnv),
      'X-Atlassian-Token': 'no-check',
      Accept: 'application/json',
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  logger.addEvent('jira_issue_attachment_response', {
    issueKey,
    status: response.status,
    uploaded: response.data,
  });

  return response.data;
}

async function getJiraIssueAttachmentNames(issueKey, runtimeEnv, logger) {
  const url = `${String(runtimeEnv.JIRA_BASE_URL).replace(/\/$/, '')}/rest/api/3/issue/${encodeURIComponent(issueKey)}`;
  const response = await axios.get(url, {
    headers: {
      Authorization: buildJiraAuthHeader(runtimeEnv),
      Accept: 'application/json',
    },
    params: {
      fields: 'attachment',
    },
  });

  const attachments = Array.isArray(response.data?.fields?.attachment) ? response.data.fields.attachment : [];
  const filenames = attachments
    .map((item) => item && typeof item === 'object' ? item.filename : null)
    .filter(Boolean);

  logger.addEvent('jira_issue_attachment_verification', {
    issueKey,
    attachmentCount: filenames.length,
    filenames,
  });

  return filenames;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveFiles(filesArg) {
  if (!filesArg) return [];
  return String(filesArg)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const absolutePath = path.isAbsolute(p) ? p : path.resolve(rootDir, p);
      return {
        input: p,
        absolutePath,
        exists: fs.existsSync(absolutePath),
        size: fs.existsSync(absolutePath) ? fs.statSync(absolutePath).size : null,
      };
    });
}

function extractExecutionIdentifiers(createJson) {
  return {
    testExecutionKey:
      createJson?.key ||
      createJson?.issueKey ||
      createJson?.testExecution?.key ||
      null,
    testExecutionId:
      createJson?.id ||
      createJson?.issueId ||
      createJson?.testExecution?.id ||
      null,
  };
}

function extractRunId(getRunJson) {
  return (
    getRunJson?.run?.id ||
    getRunJson?.id ||
    getRunJson?.testRunId ||
    null
  );
}

function finish(ok, reason, data, logger) {
  const out = { ok: !!ok, reason: reason || null, result: data };
  if (logger) {
    logger.finalize(ok ? 'success' : 'error', out);
  }
  printJson(out);
  process.exit(ok ? 0 : 1);
}

async function main() {
  ensureDir(agentTmpDir);

  const argv = parseArgs(process.argv.slice(2));
  const mcpRaw = requireFile(mcpConfigPath, 'MCP config');
  const mcp = JSON.parse(mcpRaw);
  const runtimeEnvFromMcp = mcp?.servers?.['jira-xray-tools']?.env || {};
  const mergedRuntimeEnv = { ...runtimeEnvFromMcp, ...localRuntimeEnv, ...process.env };

  const envValidation = validateRequiredEnv(mergedRuntimeEnv);
  if (!envValidation.ok) {
    throw new Error(
      `Missing required Jira/Xray environment variables: ${envValidation.missing.join(', ')}`
    );
  }

  const project = argv.project || mergedRuntimeEnv.JIRA_PROJECT_KEY;
  if (!project) throw new Error('Project key not provided and not found in MCP');

  const summary = argv.summary || `Playwright run - ${Date.now()}`;
  const testIdsCsv = argv['test-ids'] || argv['test-ids-csv'] || '';
  const testIds = testIdsCsv.split(',').map((x) => x.trim()).filter(Boolean);
  const files = resolveFiles(argv.files);
  const linkIssue = argv['link-issue'] || null;
  const manifestOut = argv.manifest
    ? path.resolve(rootDir, argv.manifest)
    : path.join(agentTmpDir, `playwright-run-manifest-${Date.now()}.json`);
  const maxAttempts = parseInt(argv['max-attempts'] || '12', 10);
  const delayMs = parseInt(argv['delay-ms'] || '3000', 10);

  const logger = createLogger({
    project,
    summary,
    testIds,
    files: files.map((f) => f.absolutePath),
    linkIssue,
    manifestOut,
    maxAttempts,
    delayMs,
  });

  logger.addEvent('input_resolved', {
    project,
    summary,
    testIds,
    files,
    linkIssue,
    manifestOut,
    maxAttempts,
    delayMs,
  });

  logger.addEvent('runtime_env_validation', {
    requiredKeys: REQUIRED_ENV_KEYS,
    presentKeys: envValidation.present,
    missingKeys: envValidation.missing,
    source: 'process.env + mcp.servers["jira-xray-tools"].env',
  });

  const missingFiles = files.filter((f) => !f.exists);
  if (missingFiles.length > 0) {
    return finish(false, 'missing_files', { missingFiles, logPath: logger.logPath }, logger);
  }

  const results = {
    cli: {},
    steps: [],
    timestamp: new Date().toISOString(),
    project,
    summary,
    testIds,
    files,
  };

  const create = runCli(
    ['create-test-execution', '--summary', summary, '--project', project],
    logger,
    'create_test_execution',
    runtimeEnvFromMcp
  );
  results.cli.create_test_execution = {
    ok: create.ok,
    exitCode: create.exitCode,
    stdout: create.stdout,
    stderr: create.stderr,
    parsed: create.json,
  };

  if (!create.ok || !create.json) {
    return finish(false, 'create_test_execution_failed', { results, logPath: logger.logPath }, logger);
  }

  const { testExecutionKey, testExecutionId } = extractExecutionIdentifiers(create.json);
  results.testExecutionKey = testExecutionKey;
  results.testExecutionId = testExecutionId;

  if (!testExecutionKey || !testExecutionId) {
    return finish(false, 'missing_test_execution_identifiers', { results, logPath: logger.logPath }, logger);
  }

  if (linkIssue) {
    const link = runCli(
      ['link-issue', '--test-exec-key', testExecutionKey, '--issue-key', linkIssue],
      logger,
      'link_issue',
      runtimeEnvFromMcp
    );
    results.cli.link_issue = {
      ok: link.ok,
      exitCode: link.exitCode,
      stdout: link.stdout,
      stderr: link.stderr,
      parsed: link.json,
    };

    if (!link.ok) {
      return finish(false, 'link_issue_failed', { results, logPath: logger.logPath }, logger);
    }
  }

  if (testIds.length > 0) {
    const add = runCli(
      ['add-tests', '--test-exec-id', String(testExecutionId), '--test-ids', testIds.join(',')],
      logger,
      'add_tests',
      runtimeEnvFromMcp
    );
    results.cli.add_tests = {
      ok: add.ok,
      exitCode: add.exitCode,
      stdout: add.stdout,
      stderr: add.stderr,
      parsed: add.json,
    };

    if (!add.ok) {
      return finish(false, 'add_tests_failed', { results, logPath: logger.logPath }, logger);
    }
  }

  let runId = null;
  const probeTestId = testIds[0] || null;

  if (probeTestId) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const g = runCli(
        ['get-test-run', '--test-exec-id', String(testExecutionId), '--test-id', probeTestId],
        logger,
        `get_test_run_attempt_${attempt}`,
        runtimeEnvFromMcp
      );

      results.cli[`get_test_run_attempt_${attempt}`] = {
        ok: g.ok,
        exitCode: g.exitCode,
        stdout: g.stdout,
        stderr: g.stderr,
        parsed: g.json,
      };

      const extractedRunId = g.ok ? extractRunId(g.json) : null;
      if (extractedRunId) {
        runId = extractedRunId;
        results.testRunId = runId;
        logger.addEvent('test_run_resolved', {
          attempt,
          probeTestId,
          testExecutionId,
          runId,
        });
        break;
      }

      await sleep(delayMs);
    }

    if (!runId) {
      return finish(false, 'test_run_not_found', {
        testExecutionId,
        probeTestId,
        maxAttempts,
        results,
        logPath: logger.logPath,
      }, logger);
    }
  }

  if (files.length > 0) {
    if (!runId) {
      return finish(false, 'missing_test_run_id_for_upload', {
        files,
        results,
        logPath: logger.logPath,
      }, logger);
    }

    const upload = runCli(
      ['upload-evidence', '--test-run-id', String(runId), '--files', files.map((f) => f.absolutePath).join(',')],
      logger,
      'upload_evidence',
      runtimeEnvFromMcp
    );

    results.cli.upload_evidence = {
      ok: upload.ok,
      exitCode: upload.exitCode,
      stdout: upload.stdout,
      stderr: upload.stderr,
      parsed: upload.json,
    };

    if (!upload.ok) {
      return finish(false, 'upload_evidence_failed', { results, logPath: logger.logPath }, logger);
    }

    results.uploaded = upload.json || null;

    if (testExecutionKey) {
      const issueAttachments = await attachFilesToJiraIssue(
        testExecutionKey,
        files.map((f) => f.absolutePath),
        runtimeEnvFromMcp,
        logger
      );
      results.jiraIssueAttachments = issueAttachments;
      results.jiraIssueAttachmentCount = Array.isArray(issueAttachments) ? issueAttachments.length : null;
      results.jiraIssueAttachmentVerification = await getJiraIssueAttachmentNames(
        testExecutionKey,
        runtimeEnvFromMcp,
        logger
      );
    }
  }

  const manifest = {
    ok: true,
    testExecutionKey,
    testExecutionId,
    testRunId: runId,
    testIds,
    files,
    timestamp: new Date().toISOString(),
    cli: results.cli,
    logPath: logger.logPath,
  };

  ensureDir(path.dirname(manifestOut));
  fs.writeFileSync(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  results.manifest = manifestOut;

  return finish(true, null, results, logger);
}

main().catch((err) => {
  const out = {
    ok: false,
    error: err.message,
    stack: err.stack,
  };
  printJson(out);
  process.exit(1);
});