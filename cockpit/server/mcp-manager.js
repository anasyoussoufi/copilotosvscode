'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const REQUEST_TIMEOUT_MS = 120000;

class McpServerProc {
  constructor(name, definition, cwd) {
    this.name = name;
    this.definition = definition;
    this.cwd = cwd;
    this.child = null;
    this.status = 'stopped'; // stopped | starting | running | error
    this.error = null;
    this.tools = [];
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.startedAt = null;
  }

  async start() {
    if (this.status === 'running' || this.status === 'starting') return;
    this.status = 'starting';
    this.error = null;
    this.tools = [];
    this.buffer = '';

    const { command, args = [], env = {} } = this.definition;
    this.child = spawn(command, args, {
      cwd: this.cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child.stdout.on('data', (chunk) => this.onData(chunk));
    this.child.stderr.on('data', () => {});
    this.child.on('exit', (code) => {
      if (this.status === 'starting') {
        this.status = 'error';
        this.error = `Processus terminé (code ${code}) pendant le démarrage`;
      } else if (this.status === 'running' && code !== 0 && code !== null) {
        this.status = 'error';
        this.error = `Le serveur s'est arrêté de façon inattendue (code ${code})`;
      } else {
        this.status = 'stopped';
      }
      this.child = null;
      this.tools = [];
      for (const [, p] of this.pending) p.reject(new Error('Serveur MCP arrêté'));
      this.pending.clear();
    });
    this.child.on('error', (err) => {
      this.status = 'error';
      this.error = err.message;
      this.child = null;
    });

    try {
      await this.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'agent-cockpit', version: '1.0.0' },
      });
      this.notify('notifications/initialized');
      const toolsResult = await this.request('tools/list', {});
      this.tools = toolsResult?.tools || [];
      this.status = 'running';
      this.startedAt = Date.now();
    } catch (error) {
      this.status = 'error';
      this.error = error.message;
      this.stop();
      throw error;
    }
  }

  stop() {
    if (this.child) {
      try {
        this.child.kill();
      } catch (_) {}
      this.child = null;
    }
    if (this.status !== 'error') this.status = 'stopped';
    this.tools = [];
    this.startedAt = null;
  }

  onData(chunk) {
    this.buffer += chunk.toString();
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch (_) {
        continue;
      }
      if (message.id !== undefined && this.pending.has(message.id)) {
        const { resolve, reject, timer } = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message || JSON.stringify(message.error)));
        else resolve(message.result);
      }
    }
  }

  request(method, params) {
    if (!this.child) return Promise.reject(new Error('Serveur MCP non démarré'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout MCP sur ${method} (${REQUEST_TIMEOUT_MS / 1000}s)`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params) {
    if (!this.child) return;
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
  }

  toJSON() {
    return {
      name: this.name,
      command: [this.definition.command, ...(this.definition.args || [])].join(' '),
      status: this.status,
      error: this.error,
      startedAt: this.startedAt,
      tools: this.tools.map((t) => ({ name: t.name, description: t.description || '' })),
    };
  }
}

class McpManager {
  constructor(workspaceRoot) {
    this.workspaceRoot = workspaceRoot;
    this.servers = new Map();
    this.reload();
  }

  reload() {
    const configPath = path.join(this.workspaceRoot, '.vscode', 'mcp.json');
    let config = { servers: {} };
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (_) {}
    const names = Object.keys(config.servers || {});
    for (const name of names) {
      if (!this.servers.has(name)) {
        this.servers.set(name, new McpServerProc(name, config.servers[name], this.workspaceRoot));
      } else {
        this.servers.get(name).definition = config.servers[name];
      }
    }
    for (const name of [...this.servers.keys()]) {
      if (!names.includes(name)) {
        this.servers.get(name).stop();
        this.servers.delete(name);
      }
    }
  }

  get(name) {
    const server = this.servers.get(name);
    if (!server) throw new Error(`Serveur MCP inconnu: ${name}`);
    return server;
  }

  list() {
    return [...this.servers.values()].map((s) => s.toJSON());
  }

  runningTools() {
    const tools = [];
    for (const server of this.servers.values()) {
      if (server.status !== 'running') continue;
      for (const tool of server.tools) {
        tools.push({ server: server.name, ...tool });
      }
    }
    return tools;
  }

  async callTool(serverName, toolName, args) {
    const server = this.get(serverName);
    if (server.status !== 'running') throw new Error(`Serveur MCP "${serverName}" non démarré`);
    return server.request('tools/call', { name: toolName, arguments: args || {} });
  }

  stopAll() {
    for (const server of this.servers.values()) server.stop();
  }
}

module.exports = McpManager;
