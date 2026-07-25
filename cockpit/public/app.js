'use strict';

/* =========================== Onglets =========================== */
const tabs = document.querySelectorAll('.tab');
tabs.forEach((tab) =>
  tab.addEventListener('click', () => {
    tabs.forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
    if (tab.dataset.tab === 'agents') loadAgents();
    if (tab.dataset.tab === 'mcp') loadMcp();
    if (tab.dataset.tab === 'settings') loadSettings();
  })
);

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderMarkdownLite(text) {
  let html = esc(text);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return html;
}

/* =========================== WebSocket =========================== */
const connIndicator = document.getElementById('conn-indicator');
const connLabel = document.getElementById('conn-label');
let ws = null;

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    connIndicator.className = 'conn online';
    connLabel.textContent = 'en ligne';
  };
  ws.onclose = () => {
    connIndicator.className = 'conn offline';
    connLabel.textContent = 'déconnecté — reconnexion…';
    setTimeout(connect, 2000);
  };
  ws.onmessage = (event) => handleEvent(JSON.parse(event.data));
}
connect();

/* =========================== Chat =========================== */
const chatMessages = document.getElementById('chat-messages');
const chatEmpty = document.getElementById('chat-empty');
const chatForm = document.getElementById('chat-form');
const chatText = document.getElementById('chat-text');
const btnSend = document.getElementById('btn-send');
let streamingEl = null;
let streamingRaw = '';

function addMessage(cls, text) {
  chatEmpty.hidden = true;
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  el.innerHTML = renderMarkdownLite(text);
  chatMessages.appendChild(el);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return el;
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatText.value.trim();
  if (!text || !ws || ws.readyState !== 1) return;
  addMessage('user', text);
  chatText.value = '';
  btnSend.disabled = true;
  streamingRaw = '';
  streamingEl = addMessage('assistant streaming', '');
  ws.send(JSON.stringify({ type: 'chat', text }));
});

chatText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'reset' }));
  chatMessages.querySelectorAll('.msg').forEach((m) => m.remove());
  chatEmpty.hidden = false;
  clearFlow();
});

function handleEvent(event) {
  switch (event.type) {
    case 'token':
      if (!streamingEl) streamingEl = addMessage('assistant streaming', '');
      streamingRaw += event.text;
      streamingEl.innerHTML = renderMarkdownLite(streamingRaw);
      chatMessages.scrollTop = chatMessages.scrollHeight;
      break;
    case 'message_done':
      if (streamingEl) streamingEl.classList.remove('streaming');
      streamingEl = null;
      streamingRaw = '';
      btnSend.disabled = false;
      finishAllNodes();
      break;
    case 'error':
      addMessage('error', event.message);
      break;
    case 'notice':
      addMessage('notice', event.message);
      break;
    case 'agent_event':
      onAgentEvent(event);
      break;
    case 'tool_start':
      onToolStart(event);
      break;
    case 'tool_end':
      onToolEnd(event);
      if (!event.ok) {
        addMessage('error', `Échec de l'outil ${event.tool} (${event.server}) :\n${event.resultPreview || 'pas de détail'}`);
      }
      break;
    case 'artifact':
      onArtifact(event);
      break;
    case 'claim_check':
      onClaimCheck(event);
      break;
    case 'validation_request':
      onValidationRequest(event);
      break;
  }
}

function onValidationRequest({ id, question }) {
  chatEmpty.hidden = true;
  const el = document.createElement('div');
  el.className = 'msg validation';
  el.innerHTML = `
    <div class="v-question">🙋 Validation demandée :<br>${renderMarkdownLite(question)}</div>
    <div class="v-actions">
      <button class="btn v-approve">👍 Valider</button>
      <button class="btn v-reject">👎 Refuser</button>
    </div>`;
  const answer = (approved) => {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'validation_response', id, approved }));
    el.querySelectorAll('button').forEach((b) => (b.disabled = true));
    el.classList.add(approved ? 'approved' : 'rejected');
    el.querySelector('.v-actions').insertAdjacentHTML('beforeend', `<span class="v-result">${approved ? '👍 validé' : '👎 refusé'}</span>`);
  };
  el.querySelector('.v-approve').addEventListener('click', () => answer(true));
  el.querySelector('.v-reject').addEventListener('click', () => answer(false));
  chatMessages.appendChild(el);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

const claimChips = new Map(); // clé de ticket -> chip (le dernier verdict remplace le précédent)

function onClaimCheck({ key, ok }) {
  let chip = claimChips.get(key);
  if (!chip) {
    chip = document.createElement('span');
    chip.className = 'chip';
    claimChips.set(key, chip);
    artifactGroup('🛡️ Vérification Jira').appendChild(chip);
  }
  if (ok) {
    chip.innerHTML = `✅ <span class="file">${esc(key)} vérifié</span>`;
  } else {
    chip.innerHTML = `🚫 <span class="file" style="color:#ffb4ae">${esc(key)} INTROUVABLE</span>`;
    addMessage('error', `🚫 Le ticket ${key} annoncé par l'agent n'existe pas dans Jira. L'agent a probablement halluciné ce résultat.`);
  }
}

/* =========================== Visualisation =========================== */
const colCore = document.getElementById('col-core');
const colAgents = document.getElementById('col-agents');
const colTools = document.getElementById('col-tools');
const flowSvg = document.getElementById('flow-svg');
const flowCanvas = document.getElementById('flow-canvas');
const artifactList = document.getElementById('artifact-list');

const nodes = new Map(); // id -> {el, col}
const edges = new Map(); // "from->to" -> {from, to, cls, active}
const artifacts = new Set();
let lastActiveAgentId = null;

function makeNode(id, column, name, extraClass = '') {
  if (nodes.has(id)) return nodes.get(id);
  const el = document.createElement('div');
  el.className = `node ${extraClass}`;
  el.dataset.id = id;
  el.innerHTML = `<div class="node-name"><span class="pulse"></span>${esc(name)}</div><div class="node-label"></div>`;
  column.appendChild(el);
  const node = { el, column };
  nodes.set(id, node);
  drawEdges();
  return node;
}

function setNodeState(id, { active, done, failed, label }) {
  const node = nodes.get(id);
  if (!node) return;
  if (active !== undefined) node.el.classList.toggle('active', active);
  if (done !== undefined) node.el.classList.toggle('done', done);
  if (failed) node.el.classList.add('failed');
  if (label !== undefined) node.el.querySelector('.node-label').textContent = label;
}

function addEdge(from, to, cls = '') {
  const key = `${from}->${to}`;
  edges.set(key, { from, to, cls, active: true });
  drawEdges();
}

function deactivateEdgesTo(to) {
  for (const edge of edges.values()) if (edge.to === to) edge.active = false;
  drawEdges();
}

function drawEdges() {
  const canvasRect = flowCanvas.getBoundingClientRect();
  flowSvg.innerHTML = '';
  flowSvg.setAttribute('width', flowCanvas.scrollWidth);
  flowSvg.setAttribute('height', flowCanvas.scrollHeight);
  for (const edge of edges.values()) {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) continue;
    const ra = a.el.getBoundingClientRect();
    const rb = b.el.getBoundingClientRect();
    const x1 = ra.right - canvasRect.left + flowCanvas.scrollLeft;
    const y1 = ra.top + ra.height / 2 - canvasRect.top + flowCanvas.scrollTop;
    const x2 = rb.left - canvasRect.left + flowCanvas.scrollLeft;
    const y2 = rb.top + rb.height / 2 - canvasRect.top + flowCanvas.scrollTop;
    const mx = (x1 + x2) / 2;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`);
    path.setAttribute('class', `edge ${edge.cls} ${edge.active ? 'active' : ''}`);
    flowSvg.appendChild(path);
  }
}
window.addEventListener('resize', drawEdges);
flowCanvas.addEventListener('scroll', drawEdges);

function ensureCoreNodes() {
  makeNode('user', colCore, '🧑 Utilisateur');
  makeNode('orchestrateur', colCore, '🎯 Orchestrateur');
}

function onAgentEvent({ agent, label, done }) {
  ensureCoreNodes();
  const isOrch = /orchestrateur/i.test(agent);
  const id = isOrch ? 'orchestrateur' : `agent:${agent}`;
  if (!isOrch) makeNode(id, colAgents, `🤖 ${agent}`, 'agent-node');
  if (done) {
    setNodeState(id, { active: false, done: true });
    deactivateEdgesTo(id);
    if (lastActiveAgentId === id) lastActiveAgentId = null;
  } else {
    setNodeState(id, { active: true, done: false, label: label || '' });
    if (isOrch) {
      addEdge('user', 'orchestrateur');
    } else {
      addEdge('orchestrateur', id, 'agent');
      lastActiveAgentId = id;
    }
  }
}

function onToolStart({ id, server, tool }) {
  ensureCoreNodes();
  const nodeId = `tool:${server}/${tool}`;
  makeNode(nodeId, colTools, `🔧 ${tool}`, '');
  const node = nodes.get(nodeId);
  node.el.querySelector('.node-label').textContent = server;
  setNodeState(nodeId, { active: true, done: false });
  addEdge(lastActiveAgentId || 'orchestrateur', nodeId);
}

function onToolEnd({ server, tool, ok }) {
  const nodeId = `tool:${server}/${tool}`;
  setNodeState(nodeId, { active: false, done: ok, failed: !ok });
  deactivateEdgesTo(nodeId);
}

const artifactGroups = new Map(); // nom d'agent -> conteneur de chips

function artifactGroup(name) {
  if (artifactGroups.has(name)) return artifactGroups.get(name);
  if (artifactList.querySelector('.muted')) artifactList.innerHTML = '';
  const group = document.createElement('div');
  group.className = 'artifact-group';
  group.innerHTML = `<div class="group-title">${esc(name)}</div><div class="group-chips"></div>`;
  artifactList.appendChild(group);
  const chips = group.querySelector('.group-chips');
  artifactGroups.set(name, chips);
  return chips;
}

const ARTIFACT_ICONS = { ticket: '🎫', screenshot: '📸', file: '📄', url: '🔗' };

function onArtifact({ kind, value, label, agent }) {
  if (artifacts.has(value)) return;
  artifacts.add(value);
  const chip = document.createElement('span');
  chip.className = `chip artifact-${kind}`;
  chip.title = value;
  const icon = ARTIFACT_ICONS[kind] || '📄';
  const text = label || value.split('/').pop() || value;
  if (kind === 'ticket' || kind === 'url') {
    chip.innerHTML = `${icon} <a href="${esc(value)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  } else {
    chip.innerHTML = `${icon} <span class="file">${esc(text)}</span>`;
  }
  artifactGroup(`🤖 ${agent || 'Orchestrateur'}`).appendChild(chip);
}

function finishAllNodes() {
  for (const [id] of nodes) {
    setNodeState(id, { active: false });
  }
  for (const edge of edges.values()) edge.active = false;
  drawEdges();
}

function clearFlow() {
  nodes.clear();
  edges.clear();
  artifacts.clear();
  artifactGroups.clear();
  claimChips.clear();
  lastActiveAgentId = null;
  colCore.querySelectorAll('.node').forEach((n) => n.remove());
  colAgents.querySelectorAll('.node').forEach((n) => n.remove());
  colTools.querySelectorAll('.node').forEach((n) => n.remove());
  flowSvg.innerHTML = '';
  artifactList.innerHTML = '<span class="muted">rien pour l\'instant</span>';
}
document.getElementById('btn-clear-flow').addEventListener('click', clearFlow);

/* =========================== Onglet Agents =========================== */
async function loadAgents() {
  const container = document.getElementById('agents-cards');
  const agents = await (await fetch('/api/agents')).json();
  container.innerHTML = '';
  for (const agent of agents) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <h3>🤖 ${esc(agent.name)}</h3>
      <div class="desc">${esc(agent.description)}</div>
      ${agent.model ? `<div class="row"><span class="badge">${esc(agent.model)}</span></div>` : ''}
      <div class="row">${(agent.tools || []).map((t) => `<span class="badge tool">${esc(t)}</span>`).join('')}</div>
      <div class="actions"><button class="btn small" data-file="${esc(agent.file)}">Voir le contrat</button></div>`;
    card.querySelector('button').addEventListener('click', async () => {
      const full = await (await fetch(`/api/agents/${encodeURIComponent(agent.file)}`)).json();
      document.getElementById('agent-dialog-title').textContent = full.name;
      document.getElementById('agent-dialog-body').textContent = full.body;
      document.getElementById('agent-dialog').showModal();
    });
    container.appendChild(card);
  }
}
document.getElementById('agent-dialog-close').addEventListener('click', () => document.getElementById('agent-dialog').close());

/* =========================== Onglet MCP =========================== */
let lastMcpJson = '';
async function loadMcp(force = true) {
  const container = document.getElementById('mcp-cards');
  const servers = await (await fetch('/api/mcp')).json();
  const json = JSON.stringify(servers);
  if (!force && json === lastMcpJson) return;
  lastMcpJson = json;
  container.innerHTML = '';
  for (const server of servers) {
    const card = document.createElement('div');
    card.className = 'card';
    const statusLabel = { running: 'démarré', stopped: 'arrêté', starting: 'démarrage…', error: 'erreur' }[server.status] || server.status;
    card.innerHTML = `
      <h3><span class="status-dot ${server.status}"></span>${esc(server.name)}</h3>
      <div class="desc"><code>${esc(server.command)}</code></div>
      <div class="row"><span class="badge">${statusLabel}</span><span class="badge tool">${server.tools.length} outils</span></div>
      ${server.error ? `<div class="err-text">${esc(server.error)}</div>` : ''}
      ${server.tools.length ? `<details><summary>outils exposés</summary><ul class="tool-list">${server.tools.map((t) => `<li><strong>${esc(t.name)}</strong> — ${esc(t.description.slice(0, 90))}</li>`).join('')}</ul></details>` : ''}
      <div class="actions">
        <button class="btn small primary" data-action="start" ${server.status === 'running' ? 'disabled' : ''}>Démarrer</button>
        <button class="btn small danger" data-action="stop" ${server.status !== 'running' ? 'disabled' : ''}>Arrêter</button>
        <button class="btn small" data-action="restart" ${server.status !== 'running' ? 'disabled' : ''}>Redémarrer</button>
      </div>`;
    card.querySelectorAll('button[data-action]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = '…';
        await fetch(`/api/mcp/${encodeURIComponent(server.name)}/${btn.dataset.action}`, { method: 'POST' });
        loadMcp();
      })
    );
    container.appendChild(card);
  }
}

/* =========================== Onglet Paramètres =========================== */
const PRESETS = {
  github: { baseUrl: 'https://models.github.ai/inference', model: 'openai/gpt-4o' },
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  ollama: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
  lmstudio: { baseUrl: 'http://localhost:1234/v1', model: '' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { baseUrl: '', model: '' },
};

const setPreset = document.getElementById('set-preset');
const setBaseUrl = document.getElementById('set-baseurl');
const setApiKey = document.getElementById('set-apikey');
const setModel = document.getElementById('set-model');
const setKeyState = document.getElementById('set-key-state');
const settingsStatus = document.getElementById('settings-status');

setPreset.addEventListener('change', () => {
  const preset = PRESETS[setPreset.value];
  if (preset && setPreset.value !== 'custom') {
    setBaseUrl.value = preset.baseUrl;
    if (preset.model) setModel.value = preset.model;
  }
});

async function loadSettings() {
  const settings = await (await fetch('/api/settings')).json();
  setPreset.value = settings.provider.preset || 'custom';
  setBaseUrl.value = settings.provider.baseUrl || '';
  setModel.value = settings.provider.model || '';
  setApiKey.value = '';
  setKeyState.textContent = settings.provider.hasApiKey ? '(une clé est enregistrée)' : '(aucune clé)';
  document.getElementById('model-warning').hidden = Boolean(settings.provider.baseUrl && settings.provider.model);
}

document.getElementById('btn-save-settings').addEventListener('click', async () => {
  settingsStatus.textContent = 'enregistrement…';
  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: {
        preset: setPreset.value,
        baseUrl: setBaseUrl.value.trim(),
        apiKey: setApiKey.value.trim(),
        model: setModel.value.trim(),
      },
    }),
  });
  settingsStatus.textContent = '✓ enregistré';
  loadSettings();
});

document.getElementById('btn-test-settings').addEventListener('click', async () => {
  settingsStatus.textContent = 'test en cours…';
  const response = await fetch('/api/settings/test', { method: 'POST' });
  const result = await response.json();
  settingsStatus.textContent = result.ok ? '✓ connexion au modèle OK' : `✗ ${result.error}`;
});

/* =========================== Init =========================== */
loadSettings();

// Rafraîchit l'onglet MCP tant qu'il est visible (les serveurs peuvent être
// auto-démarrés par le chat), sans reconstruire l'affichage si rien ne change.
setInterval(() => {
  if (document.getElementById('panel-mcp').classList.contains('active')) loadMcp(false);
}, 4000);
