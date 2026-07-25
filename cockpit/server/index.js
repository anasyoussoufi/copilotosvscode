'use strict';

const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { WebSocketServer } = require('ws');

const { loadSettings, saveSettings, publicSettings } = require('./config');
const { listAgents } = require('./agents');
const McpManager = require('./mcp-manager');
const { runChat } = require('./orchestrator');

const PORT = Number(process.env.PORT || 4600);
const workspaceRoot = path.resolve(__dirname, '..', '..');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const mcp = new McpManager(workspaceRoot);

// --- Agents -----------------------------------------------------------------
app.get('/api/agents', (_req, res) => {
  res.json(listAgents(workspaceRoot).map(({ body, ...rest }) => ({ ...rest, bodyPreview: body.slice(0, 400) })));
});
app.get('/api/agents/:file', (req, res) => {
  const agent = listAgents(workspaceRoot).find((a) => a.file === req.params.file);
  if (!agent) return res.status(404).json({ error: 'Agent inconnu' });
  res.json(agent);
});

// --- MCP --------------------------------------------------------------------
app.get('/api/mcp', (_req, res) => {
  mcp.reload();
  res.json(mcp.list());
});
app.post('/api/mcp/:name/:action', async (req, res) => {
  const { name, action } = req.params;
  try {
    const server = mcp.get(name);
    if (action === 'start') await server.start();
    else if (action === 'stop') server.stop();
    else if (action === 'restart') {
      server.stop();
      await server.start();
    } else return res.status(400).json({ error: `Action inconnue: ${action}` });
    res.json(server.toJSON());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- Paramètres -------------------------------------------------------------
app.get('/api/settings', (_req, res) => res.json(publicSettings()));
app.post('/api/settings', (req, res) => {
  const saved = saveSettings(req.body || {});
  res.json(publicSettings(saved));
});
app.post('/api/settings/test', async (_req, res) => {
  const { baseUrl, apiKey, model } = loadSettings().provider;
  if (!baseUrl || !model) return res.status(400).json({ ok: false, error: 'URL de base ou modèle manquant' });
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5 }),
    });
    if (!response.ok) {
      const text = await response.text();
      return res.status(502).json({ ok: false, error: `HTTP ${response.status}: ${text.slice(0, 300)}` });
    }
    const data = await response.json();
    res.json({ ok: true, sample: data.choices?.[0]?.message?.content ?? '' });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

// --- Chat (WebSocket) -------------------------------------------------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  let history = [];
  let busy = false;
  const pendingValidations = new Map();

  const emit = (event) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  };

  // Demande de validation humaine 👍/👎: émise vers l'UI, résolue par la
  // réponse de l'utilisateur (ou rejetée après 10 min sans réponse).
  const askUser = (question) =>
    new Promise((resolve) => {
      const id = `v_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      pendingValidations.set(id, resolve);
      emit({ type: 'validation_request', id, question });
      setTimeout(() => {
        if (pendingValidations.has(id)) {
          pendingValidations.delete(id);
          resolve({ approved: false, reason: 'Aucune réponse de l\'utilisateur après 10 minutes' });
        }
      }, 10 * 60 * 1000);
    });

  ws.on('message', async (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch (_) {
      return;
    }
    if (message.type === 'validation_response') {
      const resolve = pendingValidations.get(message.id);
      if (resolve) {
        pendingValidations.delete(message.id);
        resolve({ approved: Boolean(message.approved) });
      }
      return;
    }
    if (message.type === 'reset') {
      history = [];
      emit({ type: 'reset_done' });
      return;
    }
    if (message.type !== 'chat' || typeof message.text !== 'string') return;
    if (busy) {
      emit({ type: 'error', message: 'Une conversation est déjà en cours, attendez la fin du tour.' });
      return;
    }
    busy = true;
    try {
      // Démarrage automatique des serveurs MCP arrêtés au premier message,
      // sinon l'Orchestrateur n'a aucun outil et se retrouve BLOCKED.
      mcp.reload();
      for (const info of mcp.list()) {
        if (info.status === 'stopped') {
          emit({ type: 'notice', message: `Démarrage du serveur MCP ${info.name}…` });
          try {
            await mcp.get(info.name).start();
            emit({ type: 'notice', message: `✓ ${info.name} démarré (${mcp.get(info.name).tools.length} outils)` });
          } catch (error) {
            emit({ type: 'notice', message: `✗ ${info.name} n'a pas démarré: ${error.message}` });
          }
        }
      }
      history = await runChat({
        workspaceRoot,
        settings: loadSettings(),
        mcp,
        history,
        userText: message.text,
        emit,
        askUser,
      });
    } catch (error) {
      emit({ type: 'error', message: error.message });
      emit({ type: 'message_done' });
    } finally {
      busy = false;
    }
  });
});

process.on('SIGINT', () => {
  mcp.stopAll();
  process.exit(0);
});
process.on('SIGTERM', () => {
  mcp.stopAll();
  process.exit(0);
});

server.listen(PORT, () => {
  console.log(`Agent Cockpit démarré: http://localhost:${PORT}`);
  console.log(`Workspace: ${workspaceRoot}`);
});
