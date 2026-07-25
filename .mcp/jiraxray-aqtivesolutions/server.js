#!/usr/bin/env node
'use strict';

/*
 * MCP server AqtiveSolutions — Jira Cloud + Xray Cloud (transport stdio).
 *
 * Configuration via variables d'environnement (fournies par .vscode/mcp.json) :
 *   JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY,
 *   XRAY_CLIENT_ID, XRAY_CLIENT_SECRET, XRAY_BASE_URL (optionnel).
 */

const fs = require('node:fs');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const XRAY_DEFAULT_BASE_URL = 'https://xray.cloud.getxray.app/api/v2';

function getConfig() {
  const required = [
    'JIRA_BASE_URL',
    'JIRA_EMAIL',
    'JIRA_API_TOKEN',
    'XRAY_CLIENT_ID',
    'XRAY_CLIENT_SECRET',
  ];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Variables d'environnement manquantes: ${missing.join(', ')}. ` +
        'Renseignez-les dans .vscode/mcp.json (bloc "env" du serveur jiraxray_aqtivesolutions).'
    );
  }
  return {
    jiraBaseUrl: String(process.env.JIRA_BASE_URL).replace(/\/+$/, ''),
    jiraEmail: process.env.JIRA_EMAIL,
    jiraApiToken: process.env.JIRA_API_TOKEN,
    jiraProjectKey: process.env.JIRA_PROJECT_KEY || null,
    xrayBaseUrl: String(process.env.XRAY_BASE_URL || XRAY_DEFAULT_BASE_URL).replace(/\/+$/, ''),
    xrayClientId: process.env.XRAY_CLIENT_ID,
    xrayClientSecret: process.env.XRAY_CLIENT_SECRET,
  };
}

// ---------------------------------------------------------------------------
// Client Jira (REST v3, authentification Basic)
// ---------------------------------------------------------------------------

function jiraAuthHeader(config) {
  const token = Buffer.from(`${config.jiraEmail}:${config.jiraApiToken}`).toString('base64');
  return `Basic ${token}`;
}

async function jiraRequest(method, apiPath, { query, body, formData } = {}) {
  const config = getConfig();
  const url = new URL(`${config.jiraBaseUrl}${apiPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }

  const headers = {
    Authorization: jiraAuthHeader(config),
    Accept: 'application/json',
  };
  let requestBody;
  if (formData) {
    headers['X-Atlassian-Token'] = 'no-check';
    requestBody = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  const response = await fetch(url, { method, headers, body: requestBody });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_) {
    // réponse non-JSON (ex: 204 ou HTML d'erreur)
  }

  if (!response.ok) {
    throw new Error(
      `Jira ${method} ${apiPath} a échoué (HTTP ${response.status}): ${
        json ? JSON.stringify(json) : text.slice(0, 500)
      }`
    );
  }
  return json;
}

function toAdfDocument(text) {
  const paragraphs = String(text || '').split(/\r?\n/).map((line) => ({
    type: 'paragraph',
    content: line ? [{ type: 'text', text: line }] : [],
  }));
  return { type: 'doc', version: 1, content: paragraphs.length > 0 ? paragraphs : [{ type: 'paragraph', content: [] }] };
}

// ---------------------------------------------------------------------------
// Client Xray Cloud (REST v2 + GraphQL)
// ---------------------------------------------------------------------------

let cachedXrayToken = null;
let cachedXrayTokenExpiresAt = 0;

async function getXrayToken() {
  const now = Date.now();
  if (cachedXrayToken && now < cachedXrayTokenExpiresAt) return cachedXrayToken;

  const config = getConfig();
  const response = await fetch(`${config.xrayBaseUrl}/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.xrayClientId,
      client_secret: config.xrayClientSecret,
    }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Authentification Xray échouée (HTTP ${response.status}): ${text.slice(0, 300)}`);
  }
  cachedXrayToken = text.replace(/^"|"$/g, '').trim();
  // Les jetons Xray sont valides 24h; on garde une marge large.
  cachedXrayTokenExpiresAt = now + 12 * 60 * 60 * 1000;
  return cachedXrayToken;
}

async function xrayGraphQL(query, variables) {
  const config = getConfig();
  const token = await getXrayToken();
  const response = await fetch(`${config.xrayBaseUrl}/graphql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables: variables || {} }),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_) {}

  if (!response.ok) {
    throw new Error(`Xray GraphQL a échoué (HTTP ${response.status}): ${text.slice(0, 500)}`);
  }
  if (json && Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(`Erreurs GraphQL Xray: ${JSON.stringify(json.errors)}`);
  }
  return json ? json.data : null;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

// Résout un chemin relatif depuis WORKSPACE_ROOT (si fourni par le client MCP)
// plutôt que depuis le cwd du processus, qui varie selon le client (VS Code,
// cockpit, CLI...). Les chemins absolus passent tels quels.
function resolveFromWorkspace(p) {
  if (path.isAbsolute(p)) return p;
  return path.resolve(process.env.WORKSPACE_ROOT || process.cwd(), p);
}

const MIME_BY_EXTENSION = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.json': 'application/json',
  '.html': 'text/html',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

function guessMimeType(filePath) {
  return MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function readFileForUpload(filePath) {
  const absolutePath = resolveFromWorkspace(filePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Fichier introuvable: ${absolutePath}`);
  }
  return {
    absolutePath,
    filename: path.basename(absolutePath),
    mimeType: guessMimeType(absolutePath),
    buffer: fs.readFileSync(absolutePath),
  };
}

function toTextResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

function toErrorResult(error) {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: message }, null, 2) }], isError: true };
}

function tool(name, description, schema, handler) {
  server.tool(name, description, schema, async (args) => {
    try {
      return await handler(args);
    } catch (error) {
      return toErrorResult(error);
    }
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Crée un test Xray via l'API d'import officielle (POST /import/test/bulk),
// le chemin d'automatisation documenté par Xray. Le pipeline d'import alimente
// toutes les projections de l'interface Jira, contrairement aux mutations
// GraphQL createTest/addTestStep dont les steps peuvent rester invisibles
// dans le panneau Test Details.
async function createTestTwoPhase({ jiraFields, testTypeName, steps }) {
  const config = getConfig();
  const token = await getXrayToken();

  const payload = [
    {
      testtype: testTypeName,
      fields: jiraFields.fields,
      steps: steps.map((s) => ({
        action: s.action,
        data: s.data || '',
        result: s.result || '',
      })),
    },
  ];

  const submit = await fetch(`${config.xrayBaseUrl}/import/test/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const submitText = await submit.text();
  if (!submit.ok) {
    throw new Error(`Import Xray refusé (HTTP ${submit.status}): ${submitText.slice(0, 500)}`);
  }
  const { jobId } = JSON.parse(submitText);
  if (!jobId) throw new Error(`Pas de jobId dans la réponse d'import: ${submitText.slice(0, 300)}`);

  // L'import est asynchrone: on suit le job jusqu'à son terme (max ~60s).
  let status = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(1000);
    const poll = await fetch(`${config.xrayBaseUrl}/import/test/bulk/${jobId}/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    status = await poll.json();
    if (status.status === 'successful' || status.status === 'failed' || status.status === 'partially_successful' || status.status === 'unsuccessful') {
      break;
    }
  }

  if (!status || status.status !== 'successful') {
    throw new Error(
      `Import Xray non abouti (statut: ${status?.status || 'inconnu'}): ${JSON.stringify(status?.result?.errors || status || {}).slice(0, 500)}`
    );
  }

  const created = status.result?.issues?.[0];
  if (!created?.key) {
    throw new Error(`L'import n'a pas renvoyé de clé de ticket: ${JSON.stringify(status.result || {}).slice(0, 300)}`);
  }

  // Relecture de vérification via GraphQL.
  const readBack = await xrayGraphQL(
    'query ReadBack($issueId: String!) { getTest(issueId: $issueId) { testType { name } steps { id action data result } } }',
    { issueId: String(created.id) }
  );
  const persistedSteps = readBack?.getTest?.steps || [];
  if (persistedSteps.length !== steps.length) {
    throw new Error(
      `Vérification échouée pour ${created.key}: ${steps.length} étapes envoyées ` +
        `mais ${persistedSteps.length} persistées côté Xray.`
    );
  }

  return {
    issueId: String(created.id),
    issueKey: created.key,
    testType: readBack?.getTest?.testType?.name || testTypeName,
    stepsCreated: persistedSteps.length,
    steps: persistedSteps,
    warnings: status.result?.warnings || [],
    importJobId: jobId,
  };
}

const stepSchema = z.object({
  action: z.string().min(1).describe('Action du pas de test'),
  data: z.string().optional().describe('Données du pas de test'),
  result: z.string().optional().describe('Résultat attendu'),
});

// Lien Jira « Test » entre l'exécution et chaque test (visible sur le ticket),
// et pièces jointes Jira sur le ticket d'exécution (les preuves Xray du run ne
// sont visibles qu'en ouvrant le run). Reproduit le comportement du flux
// historique. Erreurs non bloquantes: la publication Xray a déjà réussi.
async function linkExecutionAndAttachFiles(execKey, testKeys, attachmentPaths) {
  const links = [];
  for (const testKey of testKeys) {
    try {
      await jiraRequest('POST', '/rest/api/3/issueLink', {
        body: {
          type: { name: 'Test' },
          inwardIssue: { key: execKey },
          outwardIssue: { key: testKey },
        },
      });
      links.push({ testKey, linked: true });
    } catch (error) {
      links.push({ testKey, linked: false, error: error.message });
    }
  }

  const attachments = [];
  for (const filePath of attachmentPaths) {
    try {
      const file = readFileForUpload(filePath);
      const form = new FormData();
      form.append('file', new Blob([file.buffer], { type: file.mimeType }), file.filename);
      const uploaded = await jiraRequest('POST', `/rest/api/3/issue/${encodeURIComponent(execKey)}/attachments`, {
        formData: form,
      });
      attachments.push({ filename: file.filename, attached: true, id: uploaded?.[0]?.id });
    } catch (error) {
      attachments.push({ filename: path.basename(filePath), attached: false, error: error.message });
    }
  }

  return { links, attachments };
}

// ---------------------------------------------------------------------------
// Serveur MCP et outils
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: 'jiraxray-aqtivesolutions',
  version: '1.0.0',
});

tool(
  'test_connection',
  'Valide les identifiants Jira (GET /myself) et Xray (authenticate). À utiliser en premier pour diagnostiquer la configuration.',
  {},
  async () => {
    const myself = await jiraRequest('GET', '/rest/api/3/myself');
    await getXrayToken();
    return toTextResult({
      ok: true,
      jira: { accountId: myself.accountId, displayName: myself.displayName, email: myself.emailAddress },
      xray: { authenticated: true },
      defaultProjectKey: getConfig().jiraProjectKey,
    });
  }
);

tool(
  'jira_get_issue',
  'Récupère un ticket Jira par clé (ex: AIM-123) ou id numérique.',
  {
    issueIdOrKey: z.string().min(1).describe('Clé (AIM-123) ou id numérique du ticket'),
    fields: z.string().optional().describe('Liste de champs séparés par des virgules (défaut: summary,status,issuetype,description,attachment)'),
  },
  async ({ issueIdOrKey, fields }) => {
    const issue = await jiraRequest('GET', `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`, {
      query: { fields: fields || 'summary,status,issuetype,description,attachment' },
    });
    return toTextResult({ ok: true, issue });
  }
);

tool(
  'jira_search',
  'Recherche de tickets Jira via JQL (ex: project = AIM AND issuetype = Test ORDER BY created DESC).',
  {
    jql: z.string().min(1).describe('Requête JQL'),
    maxResults: z.number().int().min(1).max(100).optional().describe('Nombre max de résultats (défaut 20)'),
    fields: z.string().optional().describe('Champs séparés par des virgules (défaut: summary,status,issuetype)'),
  },
  async ({ jql, maxResults, fields }) => {
    const result = await jiraRequest('GET', '/rest/api/3/search/jql', {
      query: {
        jql,
        maxResults: maxResults || 20,
        fields: fields || 'summary,status,issuetype',
      },
    });
    return toTextResult({ ok: true, total: result.issues?.length ?? 0, issues: result.issues || [] });
  }
);

tool(
  'jira_create_issue',
  'Crée un ticket Jira (Story, Bug, Task, Test Execution…). Le projet par défaut est JIRA_PROJECT_KEY.',
  {
    summary: z.string().min(1).describe('Résumé du ticket'),
    issueType: z.string().min(1).describe('Nom du type de ticket (ex: Bug, Story, Task, Test, Test Execution)'),
    description: z.string().optional().describe('Description en texte brut (convertie en ADF)'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
    labels: z.array(z.string()).optional().describe('Labels à appliquer'),
  },
  async ({ summary, issueType, description, projectKey, labels }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    const fields = {
      project: { key },
      summary,
      issuetype: { name: issueType },
    };
    if (description) fields.description = toAdfDocument(description);
    if (labels && labels.length > 0) fields.labels = labels;
    const created = await jiraRequest('POST', '/rest/api/3/issue', { body: { fields } });
    return toTextResult({ ok: true, issueId: created.id, issueKey: created.key, url: `${config.jiraBaseUrl}/browse/${created.key}` });
  }
);

tool(
  'jira_add_comment',
  'Ajoute un commentaire (texte brut) à un ticket Jira.',
  {
    issueIdOrKey: z.string().min(1).describe('Clé ou id du ticket'),
    body: z.string().min(1).describe('Texte du commentaire'),
  },
  async ({ issueIdOrKey, body }) => {
    const comment = await jiraRequest('POST', `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/comment`, {
      body: { body: toAdfDocument(body) },
    });
    return toTextResult({ ok: true, commentId: comment.id });
  }
);

tool(
  'jira_upload_attachment',
  'Téléverse un fichier local comme pièce jointe d\'un ticket Jira (capture d\'écran, log, rapport…).',
  {
    issueIdOrKey: z.string().min(1).describe('Clé ou id du ticket'),
    filePath: z.string().min(1).describe('Chemin absolu (ou relatif au dossier de travail) du fichier'),
  },
  async ({ issueIdOrKey, filePath }) => {
    const file = readFileForUpload(filePath);
    const form = new FormData();
    form.append('file', new Blob([file.buffer], { type: file.mimeType }), file.filename);
    const attachments = await jiraRequest(
      'POST',
      `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/attachments`,
      { formData: form }
    );
    return toTextResult({
      ok: true,
      attachments: (attachments || []).map((a) => ({ id: a.id, filename: a.filename, size: a.size, mimeType: a.mimeType })),
    });
  }
);

tool(
  'xray_create_test',
  'Crée un test Xray (type Manual par défaut) avec ses étapes, dans le projet JIRA_PROJECT_KEY.',
  {
    summary: z.string().min(1).describe('Résumé du test'),
    description: z.string().optional().describe('Description en texte brut'),
    testType: z.string().optional().describe('Type de test Xray (défaut: Manual)'),
    steps: z.array(stepSchema).optional().describe('Étapes du test (action / data / result)'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
  },
  async ({ summary, description, testType, steps, projectKey }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    const jiraFields = { fields: { summary, project: { key } } };
    // L'API GraphQL Xray attend la description en chaîne simple (pas en ADF).
    if (description) jiraFields.fields.description = String(description);
    const created = await createTestTwoPhase({
      jiraFields,
      testTypeName: testType || 'Manual',
      steps: steps || [],
    });
    return toTextResult({
      ok: true,
      ...created,
      url: created.issueKey ? `${config.jiraBaseUrl}/browse/${created.issueKey}` : undefined,
    });
  }
);

tool(
  'xray_create_test_from_file',
  'Crée un test Xray complet (test + étapes en une opération) à partir d\'un fichier artefact JSON ' +
    '(format: { summary, description, steps: [{action,data,result}], projectKey?, preconditions?, test_data? }).',
  {
    filePath: z.string().min(1).describe('Chemin du fichier artefact JSON (ex: .agent-tmp/xray-test-login-saucedemo-20260723.json)'),
    testType: z.string().optional().describe('Type de test Xray (défaut: Manual)'),
  },
  async ({ filePath, testType }) => {
    const config = getConfig();
    const absolutePath = resolveFromWorkspace(filePath);
    if (!fs.existsSync(absolutePath)) throw new Error(`Fichier introuvable: ${absolutePath}`);
    let artifact;
    try {
      artifact = JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
    } catch (error) {
      throw new Error(`JSON invalide dans ${absolutePath}: ${error.message}`);
    }

    if (!artifact.summary) throw new Error('Le fichier artefact doit contenir un champ "summary".');
    const steps = Array.isArray(artifact.steps)
      ? artifact.steps.map((s) => ({
          action: String(s.action || ''),
          ...(s.data !== undefined && s.data !== null ? { data: String(s.data) } : {}),
          ...(s.result !== undefined && s.result !== null ? { result: String(s.result) } : {}),
        }))
      : [];
    if (steps.some((s) => !s.action)) throw new Error('Chaque étape du fichier doit avoir un champ "action" non vide.');

    const key = artifact.projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: champ "projectKey" absent du fichier et JIRA_PROJECT_KEY non défini.');

    const descriptionParts = [];
    if (artifact.description) descriptionParts.push(String(artifact.description));
    if (Array.isArray(artifact.preconditions) && artifact.preconditions.length > 0) {
      descriptionParts.push(`Préconditions:\n${artifact.preconditions.map((p) => `- ${p}`).join('\n')}`);
    }
    if (Array.isArray(artifact.test_data) && artifact.test_data.length > 0) {
      descriptionParts.push(
        `Données de test:\n${artifact.test_data.map((d) => `- ${d.field}: ${d.value}`).join('\n')}`
      );
    }

    const jiraFields = { fields: { summary: String(artifact.summary), project: { key } } };
    // L'API GraphQL Xray attend la description en chaîne simple (pas en ADF).
    if (descriptionParts.length > 0) jiraFields.fields.description = descriptionParts.join('\n\n');
    if (artifact.priority) jiraFields.fields.priority = { name: String(artifact.priority) };

    // Création en deux temps (test vide puis addTestStep un par un) : les steps
    // passés inline à createTest ne sont pas toujours affichés par le panneau
    // Xray de Jira, alors que le chemin addTestStep l'est systématiquement.
    const created = await createTestTwoPhase({
      jiraFields,
      testTypeName: testType || artifact.testType || 'Manual',
      steps,
    });

    return toTextResult({
      ok: true,
      ...created,
      url: created.issueKey ? `${config.jiraBaseUrl}/browse/${created.issueKey}` : undefined,
      sourceFile: absolutePath,
    });
  }
);

tool(
  'xray_add_test_steps',
  'Ajoute des étapes à un test Xray existant (id numérique Jira du ticket Test).',
  {
    issueId: z.string().min(1).describe('Id numérique Jira du ticket Test (pas la clé)'),
    steps: z.array(stepSchema).min(1).describe('Étapes à ajouter, dans l\'ordre'),
  },
  async ({ issueId, steps }) => {
    const mutation = `
      mutation AddTestStep($issueId: String!, $step: CreateStepInput!) {
        addTestStep(issueId: $issueId, step: $step) { id action data result }
      }`;
    const added = [];
    for (const step of steps) {
      const data = await xrayGraphQL(mutation, { issueId, step });
      added.push(data?.addTestStep);
    }
    return toTextResult({ ok: true, addedSteps: added });
  }
);

tool(
  'xray_create_test_execution',
  'Crée une Test Execution Xray, optionnellement liée à des tests existants (ids numériques).',
  {
    summary: z.string().min(1).describe('Résumé de la Test Execution'),
    testIssueIds: z.array(z.string()).optional().describe('Ids numériques Jira des tests à inclure'),
    testEnvironments: z.array(z.string()).optional().describe('Environnements de test (ex: ["chrome"])'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
  },
  async ({ summary, testIssueIds, testEnvironments, projectKey }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    const mutation = `
      mutation CreateTestExecution($testIssueIds: [String], $testEnvironments: [String], $jira: JSON!) {
        createTestExecution(testIssueIds: $testIssueIds, testEnvironments: $testEnvironments, jira: $jira) {
          testExecution { issueId jira(fields: ["key"]) }
          warnings
          createdTestEnvironments
        }
      }`;
    const data = await xrayGraphQL(mutation, {
      testIssueIds: testIssueIds || [],
      testEnvironments: testEnvironments || [],
      jira: { fields: { summary, project: { key } } },
    });
    const execution = data?.createTestExecution?.testExecution;
    return toTextResult({
      ok: true,
      issueId: execution?.issueId,
      issueKey: execution?.jira?.key,
      warnings: data?.createTestExecution?.warnings || [],
      url: execution?.jira?.key ? `${config.jiraBaseUrl}/browse/${execution.jira.key}` : undefined,
    });
  }
);

tool(
  'xray_publish_execution',
  'Publie une exécution de tests via l\'API d\'import officielle Xray (POST /import/execution) : ' +
    'crée la Test Execution (ou met à jour une existante via testExecutionKey), lie les tests, pose les statuts ' +
    'et attache les preuves — le tout en un seul appel fiable pour l\'affichage Jira. ' +
    'À préférer à la séquence create_test_execution/get_test_run/update_status/upload_evidence.',
  {
    summary: z.string().optional().describe('Résumé de la Test Execution (requis si création, ignoré si testExecutionKey fourni)'),
    testExecutionKey: z.string().optional().describe('Clé d\'une Test Execution existante à mettre à jour (ex: AIM-274); omettre pour en créer une nouvelle'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
    testEnvironments: z.array(z.string()).optional().describe('Environnements de test (ex: ["chrome"])'),
    tests: z
      .array(
        z.object({
          testKey: z.string().min(1).describe('Clé Jira du test (ex: AIM-273)'),
          status: z.string().min(1).describe('Statut du run (PASSED, FAILED, EXECUTING, TODO…)'),
          comment: z.string().optional().describe('Commentaire du run'),
          evidenceFilePaths: z.array(z.string()).optional().describe('Chemins des fichiers de preuve à attacher au run'),
        })
      )
      .min(1)
      .describe('Résultats par test'),
  },
  async ({ summary, testExecutionKey, projectKey, testEnvironments, tests }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!testExecutionKey && !key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    if (!testExecutionKey && !summary) throw new Error('summary est requis pour créer une nouvelle Test Execution.');

    const payload = {
      tests: tests.map((t) => ({
        testKey: t.testKey,
        status: t.status,
        ...(t.comment ? { comment: t.comment } : {}),
        ...(t.evidenceFilePaths && t.evidenceFilePaths.length > 0
          ? {
              evidence: t.evidenceFilePaths.map((p) => {
                const file = readFileForUpload(p);
                return { data: file.buffer.toString('base64'), filename: file.filename, contentType: file.mimeType };
              }),
            }
          : {}),
      })),
    };
    if (testExecutionKey) {
      payload.testExecutionKey = testExecutionKey;
    } else {
      payload.info = {
        project: key,
        summary,
        ...(testEnvironments && testEnvironments.length > 0 ? { testEnvironments } : {}),
      };
    }

    const token = await getXrayToken();
    const response = await fetch(`${config.xrayBaseUrl}/import/execution`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Import d'exécution Xray refusé (HTTP ${response.status}): ${text.slice(0, 500)}`);
    }
    const imported = JSON.parse(text);
    const execKey = imported.key || testExecutionKey;

    // Relecture de vérification: liaison des tests + statut/preuves de chaque run.
    const execIssue = await jiraRequest('GET', `/rest/api/3/issue/${encodeURIComponent(execKey)}`, {
      query: { fields: 'summary' },
    });
    const runs = [];
    for (const t of tests) {
      const testIssue = await jiraRequest('GET', `/rest/api/3/issue/${encodeURIComponent(t.testKey)}`, {
        query: { fields: 'summary' },
      });
      const runData = await xrayGraphQL(
        `query Verify($testIssueId: String!, $testExecIssueId: String!) {
          getTestRun(testIssueId: $testIssueId, testExecIssueId: $testExecIssueId) {
            id status { name } evidence { id filename } comment
          }
        }`,
        { testIssueId: String(testIssue.id), testExecIssueId: String(execIssue.id) }
      );
      const run = runData?.getTestRun;
      if (!run?.id) {
        throw new Error(`Vérification échouée: pas de Test Run pour ${t.testKey} dans ${execKey}.`);
      }
      const expectedEvidence = (t.evidenceFilePaths || []).length;
      const actualEvidence = (run.evidence || []).length;
      if (actualEvidence < expectedEvidence) {
        throw new Error(
          `Vérification échouée pour ${t.testKey}: ${expectedEvidence} preuves envoyées mais ${actualEvidence} présentes sur le run.`
        );
      }
      runs.push({
        testKey: t.testKey,
        testRunId: run.id,
        status: run.status?.name,
        evidenceCount: actualEvidence,
        evidence: (run.evidence || []).map((e) => e.filename),
      });
    }

    // Lien Jira « Test » exécution↔test + pièces jointes visibles sur le ticket.
    const allEvidencePaths = tests.flatMap((t) => t.evidenceFilePaths || []);
    const ticket = await linkExecutionAndAttachFiles(
      execKey,
      tests.map((t) => t.testKey),
      allEvidencePaths
    );

    return toTextResult({
      ok: true,
      testExecutionKey: execKey,
      testExecutionId: imported.id || String(execIssue.id),
      runs,
      jiraLinks: ticket.links,
      jiraAttachments: ticket.attachments,
      url: `${config.jiraBaseUrl}/browse/${execKey}`,
    });
  }
);

tool(
  'xray_publish_execution_from_manifest',
  'Publication complète d\'une exécution en un appel depuis un manifest de run JSON ' +
    '(format: { testIssueKey, runAt?, status?, summary?, notes?, artifacts?: [chemins], ' +
    'steps?: [{status, actualResult?, screenshotPath?}], testExecution?: {key} }). ' +
    'Utilise l\'API d\'import officielle Xray: crée/met à jour la Test Execution, lie le test, ' +
    'pose statuts et preuves, puis vérifie par relecture.',
  {
    manifestPath: z.string().min(1).describe('Chemin du manifest de run (ex: playwright/.agent-tmp/playwright-run-login-saucedemo-20260724.json)'),
  },
  async ({ manifestPath }) => {
    const config = getConfig();
    const absoluteManifestPath = resolveFromWorkspace(manifestPath);
    if (!fs.existsSync(absoluteManifestPath)) throw new Error(`Manifest introuvable: ${absoluteManifestPath}`);
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(absoluteManifestPath, 'utf8'));
    } catch (error) {
      throw new Error(`JSON invalide dans ${absoluteManifestPath}: ${error.message}`);
    }

    const testKey = manifest.testIssueKey || manifest.issueKey;
    if (!testKey) throw new Error('Le manifest doit contenir "testIssueKey" (ou "issueKey").');

    // Les chemins du manifest peuvent être relatifs à son dossier, à son dossier
    // parent (cas des manifests écrits dans .agent-tmp/) ou au dossier courant.
    const manifestDir = path.dirname(absoluteManifestPath);
    const resolveEvidencePath = (p) => {
      if (path.isAbsolute(p)) {
        if (fs.existsSync(p)) return p;
        throw new Error(`Fichier de preuve introuvable: ${p}`);
      }
      const candidates = [
        path.resolve(manifestDir, p),
        path.resolve(manifestDir, '..', p),
        resolveFromWorkspace(p),
      ];
      const found = candidates.find((c) => fs.existsSync(c));
      if (!found) {
        throw new Error(`Fichier de preuve introuvable: ${p} (essayé: ${candidates.join(', ')})`);
      }
      return found;
    };
    const toEvidence = (p) => {
      const file = readFileForUpload(resolveEvidencePath(p));
      return { data: file.buffer.toString('base64'), filename: file.filename, contentType: file.mimeType };
    };

    const manifestSteps = Array.isArray(manifest.steps) ? manifest.steps : [];
    let globalStatus = manifest.status;
    if (!globalStatus) {
      const hasFailedStep = manifestSteps.some((s) => String(s.status || '').toUpperCase() === 'FAILED');
      globalStatus = hasFailedStep ? 'FAILED' : 'PASSED';
    }

    const testEntry = {
      testKey,
      status: globalStatus,
      comment:
        manifest.comment ||
        manifest.notes ||
        `Exécution automatisée publiée depuis ${path.basename(absoluteManifestPath)}${manifest.runAt ? ` (run: ${manifest.runAt})` : ''}`,
    };
    const globalArtifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
    if (globalArtifacts.length > 0) {
      testEntry.evidence = globalArtifacts.map(toEvidence);
    }
    if (manifestSteps.length > 0) {
      testEntry.steps = manifestSteps.map((s) => ({
        status: s.status || globalStatus,
        ...(s.actualResult || s.error ? { actualResult: s.actualResult || s.error } : {}),
        ...(s.screenshotPath ? { evidence: [toEvidence(s.screenshotPath)] } : {}),
      }));
    }

    const existingExecKey = manifest.testExecution?.key || manifest.testExecutionKey;
    const payload = { tests: [testEntry] };
    if (existingExecKey) {
      payload.testExecutionKey = existingExecKey;
    } else {
      payload.info = {
        project: manifest.projectKey || config.jiraProjectKey,
        summary:
          manifest.summary ||
          `Exécution automatisée — ${testKey} — ${manifest.runAt || new Date().toISOString()}`,
      };
      if (!payload.info.project) throw new Error('Aucune clé projet: "projectKey" absent du manifest et JIRA_PROJECT_KEY non défini.');
    }

    const token = await getXrayToken();
    const response = await fetch(`${config.xrayBaseUrl}/import/execution`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Import d'exécution Xray refusé (HTTP ${response.status}): ${text.slice(0, 500)}`);
    }
    const imported = JSON.parse(text);
    const execKey = imported.key || existingExecKey;

    // Vérification par relecture (le run peut mettre quelques secondes à être provisionné).
    const execIssue = await jiraRequest('GET', `/rest/api/3/issue/${encodeURIComponent(execKey)}`, { query: { fields: 'summary' } });
    const testIssue = await jiraRequest('GET', `/rest/api/3/issue/${encodeURIComponent(testKey)}`, { query: { fields: 'summary' } });
    let run = null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const runData = await xrayGraphQL(
        `query Verify($testIssueId: String!, $testExecIssueId: String!) {
          getTestRun(testIssueId: $testIssueId, testExecIssueId: $testExecIssueId) {
            id status { name } comment evidence { id filename }
          }
        }`,
        { testIssueId: String(testIssue.id), testExecIssueId: String(execIssue.id) }
      );
      run = runData?.getTestRun;
      if (run?.id) break;
      await sleep(3000);
    }
    if (!run?.id) throw new Error(`Vérification échouée: pas de Test Run pour ${testKey} dans ${execKey}.`);
    if (run.status?.name !== globalStatus) {
      throw new Error(`Vérification échouée: statut lu "${run.status?.name}" au lieu de "${globalStatus}" sur ${execKey}.`);
    }

    // Lien Jira « Test » exécution↔test + pièces jointes visibles sur le ticket.
    const attachablePaths = [
      ...globalArtifacts.map(resolveEvidencePath),
      ...manifestSteps.filter((s) => s.screenshotPath).map((s) => resolveEvidencePath(s.screenshotPath)),
    ];
    const ticket = await linkExecutionAndAttachFiles(execKey, [testKey], attachablePaths);

    return toTextResult({
      ok: true,
      testExecutionKey: execKey,
      testExecutionId: imported.id || String(execIssue.id),
      testKey,
      testRunId: run.id,
      status: run.status?.name,
      evidenceCount: (run.evidence || []).length,
      evidence: (run.evidence || []).map((e) => e.filename),
      stepsPublished: manifestSteps.length,
      jiraLinks: ticket.links,
      jiraAttachments: ticket.attachments,
      url: `${config.jiraBaseUrl}/browse/${execKey}`,
      sourceManifest: absoluteManifestPath,
    });
  }
);

tool(
  'xray_add_tests_to_execution',
  'Ajoute des tests existants à une Test Execution existante (ids numériques).',
  {
    executionIssueId: z.string().min(1).describe('Id numérique Jira de la Test Execution'),
    testIssueIds: z.array(z.string()).min(1).describe('Ids numériques Jira des tests à ajouter'),
  },
  async ({ executionIssueId, testIssueIds }) => {
    const mutation = `
      mutation AddTests($issueId: String!, $testIssueIds: [String]!) {
        addTestsToTestExecution(issueId: $issueId, testIssueIds: $testIssueIds) {
          addedTests
          warning
        }
      }`;
    const data = await xrayGraphQL(mutation, { issueId: executionIssueId, testIssueIds });
    return toTextResult({ ok: true, ...data?.addTestsToTestExecution });
  }
);

tool(
  'jira_link_issues',
  'Crée un lien Jira entre deux tickets. Pour lier un Test Xray à une US/Story: outwardKey = clé du test, ' +
    'inwardKey = clé de l\'US, linkTypeName = "Test" (affiche « is tested by » sur l\'US). ' +
    'Types disponibles: Test, Relates, Blocks, Duplicate, Cloners, Defect.',
  {
    outwardKey: z.string().min(1).describe('Clé du ticket source du lien (ex: le Test)'),
    inwardKey: z.string().min(1).describe('Clé du ticket cible du lien (ex: l\'US/Story)'),
    linkTypeName: z.string().optional().describe('Nom du type de lien (défaut: Test)'),
  },
  async ({ outwardKey, inwardKey, linkTypeName }) => {
    await jiraRequest('POST', '/rest/api/3/issueLink', {
      body: {
        type: { name: linkTypeName || 'Test' },
        inwardIssue: { key: inwardKey },
        outwardIssue: { key: outwardKey },
      },
    });
    return toTextResult({ ok: true, link: `${outwardKey} —[${linkTypeName || 'Test'}]→ ${inwardKey}` });
  }
);

async function getProjectId(projectKey) {
  const project = await jiraRequest('GET', `/rest/api/3/project/${encodeURIComponent(projectKey)}`);
  return String(project.id);
}

tool(
  'xray_create_folder',
  'Crée un dossier dans le Test Repository Xray du projet (ex: path "/saucelab"). Idempotent: ne renvoie pas d\'erreur si le dossier existe déjà.',
  {
    path: z.string().min(1).describe('Chemin du dossier, commençant par / (ex: /saucelab)'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
  },
  async ({ path: folderPath, projectKey }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    const projectId = await getProjectId(key);
    const normalizedPath = folderPath.startsWith('/') ? folderPath : `/${folderPath}`;
    try {
      const data = await xrayGraphQL(
        `mutation CreateFolder($projectId: String!, $path: String!) {
          createFolder(projectId: $projectId, path: $path) {
            folder { name path testsCount }
            warnings
          }
        }`,
        { projectId, path: normalizedPath }
      );
      return toTextResult({ ok: true, folder: data?.createFolder?.folder, warnings: data?.createFolder?.warnings || [] });
    } catch (error) {
      if (/already exists|existe/i.test(error.message)) {
        return toTextResult({ ok: true, folder: { path: normalizedPath }, note: 'Le dossier existait déjà.' });
      }
      throw error;
    }
  }
);

tool(
  'xray_add_tests_to_folder',
  'Range des tests Xray existants dans un dossier du Test Repository (ids numériques Jira des tickets Test).',
  {
    path: z.string().min(1).describe('Chemin du dossier (ex: /saucelab)'),
    testIssueIds: z.array(z.string()).min(1).describe('Ids numériques Jira des tests à ranger'),
    projectKey: z.string().optional().describe('Clé projet; défaut = JIRA_PROJECT_KEY'),
  },
  async ({ path: folderPath, testIssueIds, projectKey }) => {
    const config = getConfig();
    const key = projectKey || config.jiraProjectKey;
    if (!key) throw new Error('Aucune clé projet: fournissez projectKey ou définissez JIRA_PROJECT_KEY.');
    const projectId = await getProjectId(key);
    const normalizedPath = folderPath.startsWith('/') ? folderPath : `/${folderPath}`;
    const data = await xrayGraphQL(
      `mutation AddTestsToFolder($projectId: String!, $path: String!, $testIssueIds: [String]!) {
        addTestsToFolder(projectId: $projectId, path: $path, testIssueIds: $testIssueIds) {
          folder { name path testsCount }
          warnings
        }
      }`,
      { projectId, path: normalizedPath, testIssueIds }
    );
    return toTextResult({ ok: true, folder: data?.addTestsToFolder?.folder, warnings: data?.addTestsToFolder?.warnings || [] });
  }
);

tool(
  'xray_get_test_run',
  'Récupère le Test Run (id interne, statut, preuves) d\'un test au sein d\'une Test Execution.',
  {
    testIssueId: z.string().min(1).describe('Id numérique Jira du ticket Test'),
    testExecIssueId: z.string().min(1).describe('Id numérique Jira de la Test Execution'),
  },
  async ({ testIssueId, testExecIssueId }) => {
    const query = `
      query GetTestRun($testIssueId: String!, $testExecIssueId: String!) {
        getTestRun(testIssueId: $testIssueId, testExecIssueId: $testExecIssueId) {
          id
          status { name }
          comment
          evidence { id filename }
          test { issueId jira(fields: ["key"]) }
        }
      }`;
    const data = await xrayGraphQL(query, { testIssueId, testExecIssueId });
    return toTextResult({ ok: true, testRun: data?.getTestRun });
  }
);

tool(
  'xray_update_test_run_status',
  'Met à jour le statut d\'un Test Run (PASSED, FAILED, EXECUTING, TO DO…), avec commentaire optionnel.',
  {
    testRunId: z.string().min(1).describe('Id interne du Test Run (obtenu via xray_get_test_run)'),
    status: z.string().min(1).describe('Statut cible (ex: PASSED, FAILED, EXECUTING, TO DO)'),
    comment: z.string().optional().describe('Commentaire à poser sur le Test Run'),
  },
  async ({ testRunId, status, comment }) => {
    await xrayGraphQL(
      'mutation UpdateStatus($id: String!, $status: String!) { updateTestRunStatus(id: $id, status: $status) }',
      { id: testRunId, status }
    );
    if (comment) {
      await xrayGraphQL(
        'mutation UpdateComment($id: String!, $comment: String!) { updateTestRunComment(id: $id, comment: $comment) }',
        { id: testRunId, comment }
      );
    }
    return toTextResult({ ok: true, testRunId, status, commentSet: Boolean(comment) });
  }
);

tool(
  'xray_upload_evidence',
  'Attache un fichier local comme preuve (evidence) à un Test Run Xray.',
  {
    testRunId: z.string().min(1).describe('Id interne du Test Run (obtenu via xray_get_test_run)'),
    filePath: z.string().min(1).describe('Chemin du fichier à attacher (capture, log, rapport…)'),
  },
  async ({ testRunId, filePath }) => {
    const file = readFileForUpload(filePath);
    const mutation = `
      mutation AddEvidence($id: String!, $evidence: [AttachmentDataInput]!) {
        addEvidenceToTestRun(id: $id, evidence: $evidence) {
          addedEvidence
          warnings
        }
      }`;
    const data = await xrayGraphQL(mutation, {
      id: testRunId,
      evidence: [
        {
          filename: file.filename,
          mimeType: file.mimeType,
          data: file.buffer.toString('base64'),
        },
      ],
    });
    return toTextResult({ ok: true, ...data?.addEvidenceToTestRun });
  }
);

tool(
  'xray_graphql',
  'Exécute une requête GraphQL Xray arbitraire (échappatoire pour les cas non couverts par les autres outils).',
  {
    query: z.string().min(1).describe('Requête ou mutation GraphQL'),
    variables: z.record(z.any()).optional().describe('Variables GraphQL (objet JSON)'),
  },
  async ({ query, variables }) => {
    const data = await xrayGraphQL(query, variables);
    return toTextResult({ ok: true, data });
  }
);

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('[jiraxray-aqtivesolutions] Serveur MCP démarré (stdio)\n');
}

main().catch((error) => {
  process.stderr.write(`[jiraxray-aqtivesolutions] Erreur fatale: ${error?.stack || error}\n`);
  process.exit(1);
});
