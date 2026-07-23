#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const mcpConfigPath = path.join(rootDir, '.vscode', 'mcp.json');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const v = argv[i+1] && !argv[i+1].startsWith('--') ? argv[++i] : 'true';
    args[k] = v;
  }
  return args;
}

function requireFile(filePath, label) {
  if (!fs.existsSync(filePath)) throw new Error(`${label} not found: ${filePath}`);
  return fs.readFileSync(filePath, 'utf8');
}

function runCli(argsArray, cliEnv) {
  const cli = path.join(rootDir, '.mcp', 'jira-xray-tools', 'dist', 'cli.js');
  try {
    const out = execFileSync('node', [cli, ...argsArray], { encoding: 'utf8', env: cliEnv });
    return { ok: true, raw: out, json: extractLastJsonObject(out) };
  } catch (e) {
    return { ok: false, error: e.message, raw: e.stdout ? String(e.stdout) + String(e.stderr || '') : String(e) };
  }
}

function extractLastJsonObject(raw) {
  const candidates = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '{') candidates.push(i);
  }

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const candidate = raw.slice(candidates[i]).trim();
    try {
      return JSON.parse(candidate);
    } catch (_) {
      // continue until a valid trailing JSON object is found
    }
  }

  return null;
}

async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const mcpRaw = requireFile(mcpConfigPath, 'MCP config');
  const mcp = JSON.parse(mcpRaw);
  const runtimeEnv = mcp?.servers?.['jira-xray-tools']?.env || {};
  const cliEnv = { ...process.env, ...runtimeEnv };
  const project = argv.project || runtimeEnv.JIRA_PROJECT_KEY;
  if (!project) throw new Error('Project key not provided and not found in MCP');

  const summary = argv.summary || `Playwright run - ${Date.now()}`;
  const testIds = argv['test-ids'] || argv['test-ids-csv'] || '';
  const files = argv.files ? argv.files.split(',').map(p=>p.trim()).filter(Boolean) : [];
  const linkIssue = argv['link-issue'];
  const manifestOut = argv['manifest'] || path.join(rootDir, '.agent-tmp', `playwright-run-manifest-${Date.now()}.json`);

  // ensure .agent-tmp
  fs.mkdirSync(path.join(rootDir, '.agent-tmp'), { recursive: true });

  const results = { cli: {}, steps: [], timestamp: new Date().toISOString() };

  // 1) create test execution
  const create = runCli(['create-test-execution', '--summary', summary, '--project', project], cliEnv);
  results.cli.create_test_execution = create.raw || create.error;
  if (!create.ok || !create.json) return finish(false, 'create_test_execution_failed', results);
  const testExecution = create.json;
  const testExecutionKey = testExecution?.key || (create.json.testExecution && create.json.testExecution.key) || (create.json.issueKey);
  const testExecutionId = testExecution?.id || (create.json.testExecution && create.json.testExecution.id) || (create.json.issueId);
  results.testExecutionKey = testExecutionKey; results.testExecutionId = testExecutionId;

  // 2) link issue if requested
  if (linkIssue) {
    const link = runCli(['link-issue', '--test-exec-key', testExecutionKey, '--issue-key', linkIssue], cliEnv);
    results.cli.link_issue = link.raw || link.error;
    if (!link.ok) return finish(false, 'link_issue_failed', results);
  }

  // 3) add tests
  if (testIds) {
    const add = runCli(['add-tests', '--test-exec-id', String(testExecutionId), '--test-ids', testIds], cliEnv);
    results.cli.add_tests = add.raw || add.error;
    if (!add.ok) return finish(false, 'add_tests_failed', results);
  }

  // 4) poll get-test-run to obtain run id
  const maxAttempts = parseInt(argv['max-attempts'] || '10', 10);
  const delayMs = parseInt(argv['delay-ms'] || '3000', 10);
  let runId = null;
  for (let attempt=1; attempt<=maxAttempts; attempt++) {
    const g = runCli(['get-test-run', '--test-exec-id', String(testExecutionId), '--test-id', testIds.split(',')[0]], cliEnv);
    results.cli[`get_test_run_attempt_${attempt}`] = g.raw || g.error;
    if (g.ok && g.json && g.json.run && g.json.run.id) {
      runId = g.json.run.id; results.testRunId = runId; break;
    }
    await new Promise(r=>setTimeout(r, delayMs));
  }
  if (!runId) return finish(false, 'test_run_not_found', results);

  // 5) upload evidence
  if (files.length > 0) {
    const upload = runCli(['upload-evidence', '--test-run-id', runId, '--files', files.join(',')], cliEnv);
    results.cli.upload_evidence = upload.raw || upload.error;
    if (!upload.ok) return finish(false, 'upload_evidence_failed', results);
    results.uploaded = upload.json || null;
  }

  // write manifest
  const manifest = {
    ok: true,
    testExecutionKey,
    testExecutionId,
    testRunId: runId,
    files,
    timestamp: new Date().toISOString(),
    cli: results.cli,
  };
  fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2));
  results.manifest = manifestOut;

  return finish(true, null, results);

  function finish(ok, reason, data) {
    const out = { ok: !!ok, reason: reason || null, result: data };
    console.log(JSON.stringify(out, null, 2));
    process.exit(ok ? 0 : 1);
  }
}

main().catch((err)=>{
  console.error(JSON.stringify({ ok:false, error: err.message, stack: err.stack }, null, 2));
  process.exit(1);
});
