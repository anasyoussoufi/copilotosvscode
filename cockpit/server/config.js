'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');

const DEFAULTS = {
  provider: {
    preset: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: '',
  },
};

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { ...DEFAULTS, ...raw, provider: { ...DEFAULTS.provider, ...(raw.provider || {}) } };
  } catch (_) {
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
}

function saveSettings(partial) {
  const current = loadSettings();
  const next = {
    ...current,
    ...partial,
    provider: { ...current.provider, ...(partial.provider || {}) },
  };
  // Une clé vide envoyée par l'UI signifie « conserver la clé actuelle ».
  if (partial.provider && partial.provider.apiKey === '') {
    next.provider.apiKey = current.provider.apiKey;
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}

function publicSettings(settings) {
  const s = settings || loadSettings();
  return {
    provider: {
      preset: s.provider.preset,
      baseUrl: s.provider.baseUrl,
      model: s.provider.model,
      hasApiKey: Boolean(s.provider.apiKey),
    },
  };
}

module.exports = { loadSettings, saveSettings, publicSettings };
