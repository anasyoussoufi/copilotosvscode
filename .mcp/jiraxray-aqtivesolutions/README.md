# MCP jiraxray-aqtivesolutions

Serveur MCP (stdio) AqtiveSolutions pour Jira Cloud + Xray Cloud, en Node pur (aucune étape de build).

Enregistré dans `.vscode/mcp.json` sous le nom `jiraxray_aqtivesolutions` — VS Code expose donc ses outils sous le préfixe `mcp_jiraxray_aqtivesolutions_*`.

## Configuration

Variables d'environnement (fournies par le bloc `env` de `.vscode/mcp.json`) :

| Variable | Rôle |
| --- | --- |
| `JIRA_BASE_URL` | URL de l'instance Jira Cloud |
| `JIRA_EMAIL` | Email du compte Atlassian |
| `JIRA_API_TOKEN` | Jeton API Jira |
| `JIRA_PROJECT_KEY` | Clé projet par défaut (ex: `AIM`) |
| `XRAY_CLIENT_ID` / `XRAY_CLIENT_SECRET` | Identifiants API Xray Cloud |
| `XRAY_BASE_URL` | Optionnel, défaut `https://xray.cloud.getxray.app/api/v2` |

## Outils

- `test_connection` — valide les identifiants Jira et Xray
- `jira_get_issue`, `jira_search`, `jira_create_issue`, `jira_add_comment`, `jira_upload_attachment`
- `xray_create_test` — crée un test Manual avec ses étapes
- `xray_create_test_from_file` — crée le test **et** ses étapes en une opération depuis un artefact JSON (`{ summary, description, steps: [{action,data,result}], projectKey?, priority?, preconditions?, test_data? }`, ex: `.agent-tmp/xray-test-login-saucedemo-20260723.json`)
- `xray_add_test_steps` — ajoute des étapes à un test existant
- `xray_publish_execution_from_manifest` — **publication complète en un appel** depuis un manifest de run (voir ci-dessous)
- `xray_publish_execution` — même pipeline, mais paramètres inline (`summary`, `testExecutionKey?`, `tests: [{testKey, status, comment?, evidenceFilePaths?}]`) au lieu d'un fichier
- `xray_create_test_execution`, `xray_add_tests_to_execution`, `xray_get_test_run`, `xray_update_test_run_status`, `xray_upload_evidence` — outils granulaires GraphQL (⚠️ la liaison test↔execution et les preuves posées par ce chemin peuvent ne pas apparaître dans l'interface Jira; préférer les outils `xray_publish_execution*`)
- `xray_graphql` — échappatoire GraphQL Xray pour les cas non couverts

## Flux publisher (2 appels seulement)

1. `xray_create_test_from_file` avec le fichier test (ex: `.agent-tmp/xray-test-*.json`) → renvoie `issueKey`/`issueId`
2. Après le run Playwright, `xray_publish_execution_from_manifest` avec le manifest de run (ex: `playwright/.agent-tmp/playwright-run-*.json`)

Les deux outils passent par les **API d'import officielles Xray** (`POST /import/test/bulk` et `POST /import/execution`) — le seul chemin dont l'affichage Jira est fiable (steps, liaison test↔execution, preuves) — et vérifient le résultat par relecture (échec explicite sinon). Les outils de publication d'exécution ajoutent aussi sur le ticket : le **lien Jira « Test »** vers chaque test et les preuves en **pièces jointes Jira** (les preuves Xray du run ne sont visibles qu'en ouvrant le run).

⚠️ Un ticket créé via les mutations GraphQL (`createTest`, `createTestExecution`) a un affichage Jira corrompu de façon **irrécupérable** — on ne répare pas, on recrée via l'import.

Format du manifest de run :

```json
{
  "testIssueKey": "AIM-273",
  "runAt": "2026-07-24T14:15:00Z",
  "status": "PASSED",
  "summary": "optionnel — généré sinon",
  "notes": "devient le commentaire du run",
  "artifacts": [".agent-tmp/screenshots/step-1-open.png"],
  "steps": [{ "status": "PASSED", "actualResult": "…", "screenshotPath": "…" }],
  "testExecution": { "key": "AIM-274" }
}
```

Seul `testIssueKey` (ou `issueKey`) est obligatoire. `artifacts` = preuves au niveau du run; `steps` (optionnel) = statut/résultat/capture par étape; `status` global déduit des steps si absent (FAILED si au moins un step FAILED, sinon PASSED); `testExecution.key` met à jour une exécution existante au lieu d'en créer une. Les chemins relatifs sont résolus par rapport au dossier du manifest, à son parent, puis au dossier courant.

## Lancer à la main

```bash
cd .mcp/jiraxray-aqtivesolutions
npm install
JIRA_BASE_URL=... JIRA_EMAIL=... JIRA_API_TOKEN=... \
XRAY_CLIENT_ID=... XRAY_CLIENT_SECRET=... node server.js
```
