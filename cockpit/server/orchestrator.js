'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { listAgents } = require('./agents');

const MAX_TOOL_ROUNDS = 60;
const MAX_CONSECUTIVE_TOOL_FAILURES = 3;
const EVENT_MARKER = /\[\[EVT\s+({[^\]]*})\]\]/;

// Extrait les variables non sensibles de .vscode/mcp.json pour le contexte du
// modèle (le fichier lui-même est interdit de lecture car il porte les secrets).
function safeProjectContext(workspaceRoot) {
  const SAFE_KEYS = ['JIRA_BASE_URL', 'JIRA_PROJECT_KEY'];
  const found = {};
  try {
    const config = JSON.parse(fs.readFileSync(path.join(workspaceRoot, '.vscode', 'mcp.json'), 'utf8'));
    for (const server of Object.values(config.servers || {})) {
      for (const key of SAFE_KEYS) {
        if (server.env?.[key] && !found[key]) found[key] = server.env[key];
      }
    }
  } catch (_) {}
  return found;
}

function buildSystemPrompt(workspaceRoot) {
  const agents = listAgents(workspaceRoot);
  const orchestrateur = agents.find((a) => /orchestrateur/i.test(a.name));
  const others = agents.filter((a) => a !== orchestrateur);
  const projectContext = safeProjectContext(workspaceRoot);

  const lines = [
    "Tu es l'Orchestrateur d'une équipe d'agents QA (conception de tests Xray, automatisation Playwright, publication Jira/Xray).",
    "Tu joues toi-même les rôles des agents de l'équipe, phase par phase, en respectant leurs contrats ci-dessous.",
    '',
    `Racine du workspace: ${workspaceRoot}`,
    'Passe toujours des chemins ABSOLUS (préfixés par la racine ci-dessus) aux outils qui prennent un chemin de fichier.',
    ...Object.entries(projectContext).map(([k, v]) => `${k}: ${v}`),
    "Ne tente pas de lire .vscode/mcp.json ni aucun fichier de configuration contenant des secrets: les informations utiles sont ci-dessus, et les identifiants sont portés par les serveurs MCP.",
    '',
    '## Protocole de visualisation (OBLIGATOIRE)',
    "L'interface affiche ton travail en temps réel. À chaque changement de phase, émets sur une ligne seule un marqueur:",
    '[[EVT {"agent":"<nom de l\'agent>","label":"<action en cours, court>"}]]',
    "et quand la phase se termine:",
    '[[EVT {"agent":"<nom de l\'agent>","done":true}]]',
    'Ces marqueurs sont retirés du texte affiché. Émets-en systématiquement, y compris pour toi ("Orchestrateur").',
    '',
    '## Règles anti-hallucination (ABSOLUES, prioritaires sur tout le reste)',
    "- Il est INTERDIT d'annoncer une clé de ticket (ex: AIM-123), une URL ou un résultat qui n'apparaît pas LITTÉRALEMENT dans le retour d'un appel d'outil RÉUSSI de ce tour.",
    "- Si un appel d'outil échoue (résultat commençant par « Erreur » ou ok:false), tu N'INVENTES PAS la suite: tu expliques l'échec avec le message d'erreur exact, tu termines ta réponse par STATUS: BLOCKED, et tu attends l'utilisateur.",
    "- Aucun succès simulé: pas d'outil appelé = pas de résultat. Si aucun outil MCP n'est disponible, dis-le et termine en BLOCKED.",
    "- Pour créer les artefacts QA et manifests, utilise cockpit__fs_write_file. N'affirme avoir écrit un fichier que si cet appel a réussi.",
    "- Zones d'écriture autorisées (tout le reste est refusé par le système): .agent-tmp/ pour les artefacts/manifests/captures (ex: .agent-tmp/xray-test-<slug>.json); playwright/tests/*.spec.ts pour les specs Playwright; .github/agents/memoire_persistante/ pour la mémoire partagée des agents (lis le fichier existant puis réécris-le avec ta nouvelle entrée ajoutée à la fin — ne perds jamais le contenu précédent).",
    '',
    '## Outils Playwright (serveur MCP playwright)',
    "- Appelle d'abord browser_snapshot, puis utilise EXACTEMENT les ref retournés (ex: \"e12\") dans browser_click / browser_type / browser_fill_form. N'invente JAMAIS de sélecteur CSS et ne passe jamais de sélecteur vide.",
    "- Avant de sauvegarder une capture (browser_take_screenshot) dans un nouveau dossier, crée-le avec cockpit__fs_make_dir. Sans cela, l'écriture échoue (ENOENT).",
    "- Si un même outil échoue 2 fois de suite avec la même erreur, n'insiste pas une 3e fois: change d'approche ou termine en STATUS: BLOCKED avec l'erreur exacte.",
    '',
    '## Validation humaine',
    "- Aux points de validation humaine exigés par les contrats (avant publication Jira/Xray, avant exécution sensible), appelle cockpit__ask_user_validation avec une question claire et attends la réponse. Si approved:false, n'exécute pas l'action: propose une alternative ou termine proprement.",
    '',
    '## Règles',
    "- Utilise les outils MCP disponibles pour toute action réelle (Jira, Xray, Playwright). N'invente jamais un résultat d'outil.",
    "- Pour exécuter la suite de tests Playwright du repo, utilise cockpit__run_playwright_tests (options grep/project).",
    "- Cite les clés de tickets, URLs et chemins de fichiers réellement retournés par les outils.",
    "- Réponds en français, de façon structurée et concise.",
  ];

  if (orchestrateur) {
    lines.push('', '## Ton contrat (Orchestrateur)', orchestrateur.body.trim());
  }
  if (others.length > 0) {
    lines.push('', '## Contrats des agents que tu incarnes');
    for (const agent of others) {
      lines.push('', `### ${agent.name}`, `_${agent.description}_`, agent.body.trim());
    }
  }
  return lines.join('\n');
}

function sanitizeFnName(name) {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

// Outils fichiers intégrés au cockpit: lecture partout dans le workspace,
// écriture restreinte aux dossiers .agent-tmp/ (artefacts QA, manifests).
// Fichiers contenant des secrets: lecture interdite au modèle.
const SENSITIVE_FILE = /(^|\/)(\.vscode\/mcp\.json|cockpit\/config\.json|\.env[^/]*)$/;

function builtinTools(workspaceRoot, askUser) {
  const resolveInWorkspace = (p) => {
    const abs = path.resolve(workspaceRoot, String(p).trim());
    if (abs !== workspaceRoot && !abs.startsWith(workspaceRoot + path.sep)) {
      throw new Error(`Chemin hors du workspace refusé: ${p}`);
    }
    return abs;
  };
  // Zones autorisées en écriture: artefacts temporaires, specs Playwright,
  // et la mémoire partagée des agents (exigée par leurs contrats).
  const WRITABLE_ZONES = [
    /(^|\/)\.agent-tmp(\/|$)/,
    /(^|\/)(playwright\/)?tests?\/[^/]+\.(spec|test)\.(ts|js|mjs)$/,
    /(^|\/)\.github\/agents\/memoire_persistante\//,
  ];
  const assertWritable = (abs) => {
    const relative = abs.startsWith(workspaceRoot) ? abs.slice(workspaceRoot.length + 1) : abs;
    if (!WRITABLE_ZONES.some((zone) => zone.test(relative))) {
      throw new Error(
        `Écriture refusée (${abs}): zones autorisées = .agent-tmp/ (artefacts), ` +
          `playwright/tests/*.spec.ts ou tests/*.spec.ts (specs Playwright), ` +
          `.github/agents/memoire_persistante/ (mémoire partagée). ` +
          `Pour un artefact, réessaie avec .agent-tmp/${path.basename(abs)}`
      );
    }
    return abs;
  };
  return [
    {
      name: 'fs_write_file',
      description:
        "Écrit un fichier texte dans le workspace (UNIQUEMENT sous un dossier .agent-tmp/, ex: .agent-tmp/xray-test-<slug>.json). Crée les dossiers manquants. À utiliser pour les artefacts QA et manifests de run.",
      parameters: {
        type: 'object',
        required: ['path', 'content'],
        properties: {
          path: { type: 'string', description: 'Chemin relatif à la racine du workspace' },
          content: { type: 'string', description: 'Contenu texte complet du fichier' },
        },
      },
      handler: ({ path: p, content }) => {
        const abs = assertWritable(resolveInWorkspace(p));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content);
        return JSON.stringify({ ok: true, written: abs, bytes: Buffer.byteLength(content) });
      },
    },
    {
      name: 'fs_make_dir',
      description:
        "Crée un dossier (récursif) dans le workspace (UNIQUEMENT sous .agent-tmp/). À appeler AVANT de sauvegarder des captures Playwright dans un nouveau dossier.",
      parameters: {
        type: 'object',
        required: ['path'],
        properties: { path: { type: 'string', description: 'Chemin relatif du dossier à créer' } },
      },
      handler: ({ path: p }) => {
        const abs = assertWritable(resolveInWorkspace(p));
        fs.mkdirSync(abs, { recursive: true });
        return JSON.stringify({ ok: true, created: abs });
      },
    },
    {
      name: 'fs_read_file',
      description: 'Lit un fichier texte du workspace (max 100 Ko).',
      parameters: {
        type: 'object',
        required: ['path'],
        properties: { path: { type: 'string', description: 'Chemin relatif à la racine du workspace' } },
      },
      handler: ({ path: p }) => {
        const abs = resolveInWorkspace(p);
        if (SENSITIVE_FILE.test(abs)) {
          throw new Error(
            'Fichier sensible (secrets) — lecture refusée. La clé projet et l\'URL Jira sont déjà dans ton contexte système; les identifiants sont portés par les serveurs MCP eux-mêmes.'
          );
        }
        const stat = fs.statSync(abs);
        if (stat.size > 100 * 1024) throw new Error(`Fichier trop volumineux (${stat.size} octets, max 100 Ko)`);
        return fs.readFileSync(abs, 'utf8');
      },
    },
    {
      name: 'fs_list_files',
      description: "Liste le contenu d'un dossier du workspace (non récursif).",
      parameters: {
        type: 'object',
        properties: { dir: { type: 'string', description: 'Chemin relatif du dossier (défaut: racine du workspace)' } },
      },
      handler: ({ dir }) => {
        const abs = resolveInWorkspace(dir || '.');
        const entries = fs.readdirSync(abs, { withFileTypes: true });
        return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).join('\n') || '(vide)';
      },
    },
    {
      name: 'run_playwright_tests',
      description:
        "Exécute la suite de tests Playwright du workspace (npx playwright test) et renvoie le rapport. " +
        "Options: grep (filtre par titre de test), project (nom d'un projet Playwright défini dans la config). Timeout 5 min.",
      parameters: {
        type: 'object',
        properties: {
          grep: { type: 'string', description: 'Filtre --grep sur les titres de tests' },
          project: { type: 'string', description: 'Nom du projet Playwright (--project)' },
        },
      },
      handler: ({ grep, project }) =>
        new Promise((resolve) => {
          const args = ['playwright', 'test', '--reporter=line'];
          if (grep) args.push('--grep', grep);
          if (project) args.push('--project', project);
          const child = spawn('npx', args, { cwd: workspaceRoot, env: process.env });
          let output = '';
          child.stdout.on('data', (c) => (output += c));
          child.stderr.on('data', (c) => (output += c));
          const timer = setTimeout(() => {
            child.kill();
            output += '\n[TIMEOUT après 5 minutes]';
          }, 300000);
          child.on('close', (code) => {
            clearTimeout(timer);
            resolve(JSON.stringify({ ok: code === 0, exitCode: code, command: `npx ${args.join(' ')}`, report: output.slice(-8000) }));
          });
          child.on('error', (error) => {
            clearTimeout(timer);
            resolve(JSON.stringify({ ok: false, exitCode: -1, report: `Erreur de lancement: ${error.message}` }));
          });
        }),
    },
    ...(askUser
      ? [
          {
            name: 'ask_user_validation',
            description:
              "Affiche à l'utilisateur une demande de validation avec boutons 👍/👎 et ATTEND sa réponse. " +
              "À utiliser aux points de validation humaine exigés par les contrats (avant publication Jira/Xray, exécution sensible). " +
              "Retourne {approved: true|false}. Si false, n'exécute PAS l'action.",
            parameters: {
              type: 'object',
              required: ['question'],
              properties: { question: { type: 'string', description: 'Question claire et factuelle à valider (ce qui va être fait, sur quoi)' } },
            },
            handler: async ({ question }) => JSON.stringify(await askUser(question)),
          },
        ]
      : []),
  ];
}

function bridgeTools(mcp, workspaceRoot, askUser) {
  const bridged = [];
  const lookup = new Map();
  for (const tool of builtinTools(workspaceRoot, askUser)) {
    const fnName = sanitizeFnName(`cockpit__${tool.name}`);
    lookup.set(fnName, { server: 'cockpit', tool: tool.name, builtin: tool.handler });
    bridged.push({
      type: 'function',
      function: { name: fnName, description: tool.description, parameters: tool.parameters },
    });
  }
  for (const tool of mcp.runningTools()) {
    const fnName = sanitizeFnName(`${tool.server}__${tool.name}`);
    lookup.set(fnName, { server: tool.server, tool: tool.name });
    bridged.push({
      type: 'function',
      function: {
        name: fnName,
        description: (tool.description || '').slice(0, 1000),
        parameters: tool.inputSchema || { type: 'object', properties: {} },
      },
    });
  }
  return { bridged, lookup };
}

// Ne retient que les artefacts pertinents: tickets Jira (URLs /browse/) et
// fichiers produits sous .agent-tmp/. Tout le bruit (liens de pages visitées,
// URLs REST/avatars Jira, fragments) est ignoré.
function detectArtifacts(text, emit, workspaceRoot) {
  if (!text) return;
  const seen = new Set();
  for (const match of text.matchAll(/https?:\/\/[^\s"'<>\\)\]}]+\/browse\/([A-Z][A-Z0-9]{1,9}-\d+)/g)) {
    const key = match[1];
    if (seen.has(`t:${key}`)) continue;
    seen.add(`t:${key}`);
    emit({ type: 'artifact', kind: 'ticket', value: match[0], label: key });
  }
  for (const match of text.matchAll(/(?:[\w./~-]*\/)?[\w.-]+\.(?:png|jpe?g|json|html|md|webm|log|txt)\b/g)) {
    let value = match[0];
    if (!value.includes('.agent-tmp')) continue;
    if (workspaceRoot && value.startsWith(workspaceRoot)) value = value.slice(workspaceRoot.length + 1);
    value = value.replace(/^\.\//, '');
    if (seen.has(`f:${value}`)) continue;
    seen.add(`f:${value}`);
    const kind = /\.(png|jpe?g|webm)$/i.test(value) ? 'screenshot' : 'file';
    emit({ type: 'artifact', kind, value, label: value.split('/').pop() });
  }
}

// Extrait les marqueurs [[EVT {...}]] d'un flux de texte, en tolérant les
// marqueurs coupés entre deux chunks. Renvoie le texte affichable.
function createMarkerParser(emit) {
  let held = '';
  return {
    push(chunk) {
      let text = held + chunk;
      held = '';
      let out = '';
      for (;;) {
        const match = text.match(EVENT_MARKER);
        if (match) {
          out += text.slice(0, match.index);
          try {
            const payload = JSON.parse(match[1]);
            emit({ type: 'agent_event', agent: payload.agent || 'Agent', label: payload.label || '', done: Boolean(payload.done) });
          } catch (_) {}
          text = text.slice(match.index + match[0].length);
          continue;
        }
        const partialAt = text.lastIndexOf('[[');
        if (partialAt >= 0 && !text.slice(partialAt).includes(']]')) {
          out += text.slice(0, partialAt);
          held = text.slice(partialAt);
        } else {
          out += text;
        }
        break;
      }
      return out;
    },
    flush() {
      const rest = held;
      held = '';
      return rest;
    },
  };
}

async function streamCompletion({ settings, messages, tools, emit, signal }) {
  const { baseUrl, apiKey, model } = settings.provider;
  if (!baseUrl || !model) {
    throw new Error("Modèle non configuré: renseignez l'URL de base et le nom du modèle dans l'onglet Paramètres.");
  }
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  let response;
  try {
    response = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    }),
    });
  } catch (error) {
    throw new Error(`Impossible de joindre le modèle à ${url} — vérifiez l'onglet Paramètres (${error.message})`);
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Le modèle a répondu HTTP ${response.status}: ${text.slice(0, 400)}`);
  }

  const parser = createMarkerParser(emit);
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let content = '';
  const toolCalls = [];
  let finishReason = null;

  for await (const chunk of response.body) {
    sseBuffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = sseBuffer.indexOf('\n')) >= 0) {
      const line = sseBuffer.slice(0, idx).trim();
      sseBuffer = sseBuffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch (_) {
        continue;
      }
      const choice = parsed.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice.delta || {};
      if (delta.content) {
        content += delta.content;
        const visible = parser.push(delta.content);
        if (visible) emit({ type: 'token', text: visible });
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const i = tc.index ?? 0;
          if (!toolCalls[i]) toolCalls[i] = { id: tc.id || `call_${i}`, type: 'function', function: { name: '', arguments: '' } };
          if (tc.id) toolCalls[i].id = tc.id;
          if (tc.function?.name) toolCalls[i].function.name += tc.function.name;
          if (tc.function?.arguments) toolCalls[i].function.arguments += tc.function.arguments;
        }
      }
    }
  }
  const tail = parser.flush();
  if (tail) emit({ type: 'token', text: tail });

  return { content, toolCalls: toolCalls.filter(Boolean), finishReason };
}

// Vérifie dans Jira les clés de tickets affirmées dans la réponse finale, via
// un serveur MCP démarré qui expose jira_get_issue. Garde-fou anti-hallucination.
async function verifyTicketClaims({ content, mcp, emit }) {
  const NOT_TICKETS = /^(UTF|ISO|SHA|MD|RFC|HTTP|HTTPS|API|JSON|HTML|CSS|EVT|ES|CVE|OAUTH|TLS|SSL|IP|IPV|GPT|L)-/;
  const keys = [...new Set([...(content || '').matchAll(/\b([A-Z][A-Z0-9]{1,9}[-‑]\d+)\b/g)].map((m) => m[1].replace('‑', '-')))].filter(
    (k) => !NOT_TICKETS.test(k)
  );
  if (keys.length === 0) return;
  const provider = mcp.runningTools().find((t) => t.name === 'jira_get_issue');
  if (!provider) return;
  for (const key of keys.slice(0, 10)) {
    try {
      const result = await mcp.callTool(provider.server, 'jira_get_issue', { issueIdOrKey: key });
      const ok = !result?.isError;
      emit({ type: 'claim_check', key, ok });
    } catch (_) {
      emit({ type: 'claim_check', key, ok: false });
    }
  }
}

async function runChat({ workspaceRoot, settings, mcp, history, userText, emit: rawEmit, signal, askUser }) {
  // Suit l'agent actif (dernier marqueur [[EVT]] non terminé) pour attribuer
  // les artefacts et appels d'outils au bon agent dans la visualisation.
  let currentAgent = 'Orchestrateur';
  const emit = (event) => {
    if (event.type === 'agent_event' && !event.done && event.agent) currentAgent = event.agent;
    rawEmit(event);
  };
  const { bridged, lookup } = bridgeTools(mcp, workspaceRoot, askUser);
  const messages = [
    { role: 'system', content: buildSystemPrompt(workspaceRoot) },
    ...history,
    { role: 'user', content: userText },
  ];
  emit({ type: 'agent_event', agent: 'Orchestrateur', label: 'analyse de la demande' });
  let failedTools = 0;
  let consecutiveFailures = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const { content, toolCalls, finishReason } = await streamCompletion({ settings, messages, tools: bridged, emit, signal });

    if (toolCalls.length === 0 || finishReason === 'stop') {
      messages.push({ role: 'assistant', content });
      if (failedTools > 0) {
        emit({ type: 'error', message: `⚠️ ${failedTools} appel(s) d'outil ont échoué pendant ce tour — vérifiez les affirmations de l'agent ci-dessus.` });
      }
      await verifyTicketClaims({ content, mcp, emit });
      emit({ type: 'agent_event', agent: 'Orchestrateur', done: true });
      emit({ type: 'message_done' });
      return messages.slice(1); // sans le message system (recomposé à chaque tour)
    }

    messages.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      const target = lookup.get(call.function.name);
      let args = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch (_) {}
      const callId = call.id;
      emit({ type: 'tool_start', id: callId, server: target?.server || '?', tool: target?.tool || call.function.name, args });

      let resultText;
      let ok = true;
      if (!target) {
        ok = false;
        resultText = `Outil inconnu: ${call.function.name}`;
      } else if (target.builtin) {
        try {
          resultText = String(await target.builtin(args));
        } catch (error) {
          ok = false;
          resultText = `Erreur: ${error.message}`;
        }
      } else {
        try {
          const result = await mcp.callTool(target.server, target.tool, args);
          resultText = (result?.content || [])
            .map((c) => (c.type === 'text' ? c.text : `[${c.type}]`))
            .join('\n');
          if (result?.isError) ok = false;
        } catch (error) {
          ok = false;
          resultText = `Erreur: ${error.message}`;
        }
      }
      if (!ok) {
        failedTools += 1;
        consecutiveFailures += 1;
      } else {
        consecutiveFailures = 0;
      }
      detectArtifacts(resultText, (event) => emit({ ...event, agent: currentAgent }), workspaceRoot);
      emit({ type: 'tool_end', id: callId, server: target?.server || '?', tool: target?.tool || call.function.name, ok, resultPreview: (resultText || '').slice(0, 600) });
      messages.push({ role: 'tool', tool_call_id: callId, content: (resultText || '').slice(0, 30000) });
    }

    // Disjoncteur: trop d'échecs consécutifs → bilan final forcé sans outils,
    // pour éviter que le modèle boucle jusqu'à la limite de tours.
    if (consecutiveFailures >= MAX_CONSECUTIVE_TOOL_FAILURES) {
      emit({ type: 'error', message: `⛔ ${consecutiveFailures} échecs d'outils consécutifs — arrêt du tour, bilan demandé au modèle.` });
      messages.push({
        role: 'user',
        content:
          "ARRÊT SYSTÈME: trop d'échecs d'outils consécutifs. N'appelle plus aucun outil. Résume factuellement ce qui a RÉELLEMENT été accompli (uniquement ce que les retours d'outils réussis prouvent), cite les erreurs exactes rencontrées, et termine par STATUS: BLOCKED.",
      });
      const final = await streamCompletion({ settings, messages, tools: [], emit, signal });
      messages.push({ role: 'assistant', content: final.content });
      await verifyTicketClaims({ content: final.content, mcp, emit });
      emit({ type: 'agent_event', agent: 'Orchestrateur', done: true });
      emit({ type: 'message_done' });
      return messages.slice(1);
    }
  }

  emit({ type: 'error', message: `Limite de ${MAX_TOOL_ROUNDS} tours d'outils atteinte.` });
  emit({ type: 'message_done' });
  return messages.slice(1);
}

module.exports = { runChat, buildSystemPrompt, builtinTools, detectArtifacts };
