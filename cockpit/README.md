# Agent Cockpit

UI web de pilotage de l'Orchestrateur multi-agents Jira/Xray du projet.

## Démarrage

```bash
cd cockpit
npm install
npm start          # http://localhost:4600  (PORT=xxxx pour changer)
```

## Fonctionnalités

- **Console** : chat conversationnel avec l'Orchestrateur (streaming), et à droite la visualisation temps réel — agents actifs (qui fait quoi), outils MCP appelés, flèches animées, artefacts (fichiers, manifests) et URLs créées (tickets Jira) cliquables.
- **Agents** : les agents de `.github/agents/*.agent.md` avec description, modèle, outils, et le contrat complet.
- **MCP** : les serveurs de `.vscode/mcp.json` — statut, outils exposés, boutons Démarrer / Arrêter / Redémarrer (processus réels gérés par le backend).
- **Paramètres** : connexion au modèle via API compatible OpenAI — préréglages GitHub Models, DeepSeek, Ollama, LM Studio, OpenAI, ou personnalisé (URL de base + clé API + modèle), avec test de connexion. Stocké dans `cockpit/config.json` (non versionné). Pour DeepSeek, utilisez `deepseek-chat` (le mode `deepseek-reasoner` gère mal le function-calling nécessaire aux outils).

## Fonctionnement

Le backend (Express + WebSocket) recompose l'Orchestrateur hors de VS Code : il charge le contrat de l'Orchestrateur et des autres agents comme prompt système, ponte les outils des serveurs MCP **démarrés** en function-calling OpenAI, et exécute la boucle agentique en streamant chaque événement (tokens, appels d'outils, phases d'agents, artefacts) vers l'UI.

⚠️ Pour que l'Orchestrateur puisse agir, démarrez au moins le serveur MCP `jiraxray_aqtivesolutions` dans l'onglet MCP, et configurez un modèle dans Paramètres.
