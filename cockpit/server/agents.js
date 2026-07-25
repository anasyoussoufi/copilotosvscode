'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Parse minimal du frontmatter YAML des fichiers .agent.md (clés simples + listes inline).
function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const [, key, value] = kv;
    if (value.startsWith('[') && value.endsWith(']')) {
      meta[key] = value
        .slice(1, -1)
        .split(',')
        .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      meta[key] = value.trim();
    }
  }
  return { meta, body: match[2] };
}

function listAgents(workspaceRoot) {
  const dir = path.join(workspaceRoot, '.github', 'agents');
  let entries = [];
  try {
    entries = fs.readdirSync(dir).filter((f) => f.endsWith('.agent.md'));
  } catch (_) {
    return [];
  }
  return entries.map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    return {
      file,
      name: meta.name || file.replace(/\.agent\.md$/, ''),
      description: meta.description || '',
      model: meta.model || '',
      tools: Array.isArray(meta.tools) ? meta.tools : [],
      body,
    };
  });
}

function readAgentBody(workspaceRoot, fileName) {
  const agent = listAgents(workspaceRoot).find((a) => a.file === fileName);
  return agent ? agent.body : null;
}

module.exports = { listAgents, readAgentBody };
