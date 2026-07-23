# Templates partagés — QA Test Designer / Publisher Jira-Xray / Orchestrateur

Ce fichier est la source unique des templates à respecter par tous les agents qui créent ou
modifient des tests Xray / tickets Jira via les outils MCP `jira-xray-tools/*`. Il complète
(et ne remplace pas) le schéma JSON défini dans `QA Test Designer.agent.md` et la table
`operation -> outil MCP` définie dans `PublisherJiraXray.agent.md`.

## A. Template de description (simple et robuste)

Pour `create_xray_test` (et, par cohérence, `update_jira_issue`), la `description` DOIT être
volontairement simple : texte court, plat, sans mise en forme avancée.

Template recommandé :

```
Objectif: <une phrase factuelle>
Préconditions: <liste courte en texte simple, séparée par "; ">
Résultat attendu global: <une phrase factuelle observable>
```

Règles strictes :
- Description courte (idéalement 1 à 3 lignes, max ~600 caractères).
- Les détails procéduraux vont UNIQUEMENT dans `steps` (`action`/`data`/`result`).
- Interdits dans `description` :
  - tableaux (`||...||`, `|...|`)
  - titres wiki (`h1.`, `h2.`, `h3.`...)
  - listes markdown/wiki (`-`, `*`, `1.`...) et HTML riche (`<table>`, `<ul>`, `<li>`, etc.)
- `description` sert de contexte minimal, jamais de duplicat complet des étapes.

## B. Checklist anti-hallucination (obligatoire pour Publisher Jira Xray, et tout agent qui appelle un outil MCP)

Un agent ne DOIT JAMAIS annoncer un succès, une clé de ticket, une URL, un nombre d'étapes ou un
`ok: true` sans avoir réellement invoqué l'outil MCP correspondant DANS CE MÊME tour de réponse.

- Interdiction absolue de rédiger un résultat plausible ("Décision: publication effectuée avec
  succès", "6 étapes publiées") sans citer le retour brut de l'outil (ex: `issueId`, liste des
  `steps[].id`, `{"ok": true}`).
- Si l'outil n'a pas pu être appelé (pas d'accès à `jira-xray-tools/*`, erreur, timeout), la
  réponse DOIT être `BLOCKED` ou `NEEDS_REVIEW` avec l'erreur exacte — jamais un succès simulé.
- Toute réponse annonçant une clé Jira (ex: `AIM-153`) doit être accompagnée du retour d'outil qui
  l'a produite. Une clé mentionnée sans appel d'outil tracé dans la même réponse est considérée
  comme une hallucination et doit être rejetée par l'orchestrateur.

## C. Vérification post-publication obligatoire (Publisher Jira Xray)

Après tout `creer_test_xray_avec_les_steps` ou `add_test_steps`, le Publisher DOIT enchaîner un appel de
vérification avant de déclarer le travail terminé :

1. `create_xray_test` / `update_xray_test_steps` → appeler `get_test_steps(issueIdOrKey)` et
   comparer le nombre de steps retournées au nombre attendu dans l'artefact. Si 0 step ou nombre
   différent : ne pas déclarer de succès, signaler l'écart, et suivre le diagnostic MCP (section D).
2. `create_jira_issue` / `update_jira_issue` → s'appuyer sur le retour direct de l'outil
   (`ok: true` + `issueIdOrKey`/clé retournée) ; pas d'appel supplémentaire nécessaire.
3. Le rapport final doit inclure la preuve de vérification (nombre de steps confirmé, ou `ok: true`
   cité) en plus de l'URL.

## D. Diagnostic rapide en cas d'échec silencieux (steps manquantes, schéma d'outil incomplet)

Si `creer_test_xray_avec_les_steps`/`add_test_steps` réussit apparemment mais que la vérification (section C) montre
0 step, ou si l'outil rejette le paramètre `steps` avec une erreur de schéma :

1. Appeler `test_connection` pour confirmer que le MCP répond.
2. Refaire un `tool_search` pour vérifier si le schéma de l'outil expose bien `steps` /
   `add_test_steps` / `get_test_steps` (plusieurs process MCP obsolètes peuvent coexister et
   exposer un schéma périmé sous un suffixe différent).
3. Ne jamais tenter de contourner en écrivant les étapes dans `description` — ce n'est jamais
   équivalent aux steps natifs Xray.
4. Si le schéma reste périmé après ces vérifications, répondre `BLOCKED` et demander à
   l'utilisateur de recharger la fenêtre VS Code (les process MCP obsolètes ne sont pas nettoyés
   automatiquement) plutôt que de simuler un résultat.

## E. Rappel — limitation Dataset Xray

L'API publique Xray n'expose aucune mutation d'écriture pour les "Jeu de données" (Datasets) —
seules `getDataset`/`getDatasets` en lecture existent.

Conséquence :
- ne pas tenter de représenter un Dataset avec des tableaux/mises en forme dans `description`;
- utiliser `dataset_row_proposal` dans l'artefact JSON pour les valeurs proposées;
- demander l'ajout manuel dans Jira (Test Details > Data Sets).

Ne jamais prétendre avoir créé un Dataset natif via API.

## F. Publication des résultats d'exécution et des artefacts

Quand un test a été exécuté et que l'utilisateur demande de publier le résultat avec les preuves :

1. Le chemin nominal est piloté par `Automation Developer` : il produit les artefacts de run
   Playwright puis crée la `Test Execution` liée au test Xray et y publie les preuves.
2. Le `Runner Reporter` peut produire un manifeste JSON dans `.agent-tmp` avec un nom explicite,
   par exemple `.agent-tmp/execution-evidence-<slug>.json`, uniquement si demandé.
3. Ce manifeste doit contenir au minimum :
   - `operation: "publish_execution_evidence"`
   - `testExecutionKey`
   - `testKey`
   - `testRunId` si connu
   - `status` (`PASS` | `FAIL` | `INCONCLUSIVE`)
   - `duration`
   - `summary`
   - `artifacts`: tableau de chemins absolus vers les fichiers à publier
   - `reportPath`: chemin absolu du rapport principal si distinct
   - `executionNotes`: synthèse courte et factuelle
4. Le `Publisher Jira Xray` intervient uniquement en fallback explicite (blocage Automation Developer)
   et doit considérer ce manifeste comme la source de vérité pour la publication.
5. Les fichiers doivent être joints en priorité comme pièces jointes Jira sur le ticket de
   `Test Execution`, car c'est l'endroit visible dans l'interface Jira/Xray que l'utilisateur
   consulte le plus souvent.
6. Si l'outillage disponible permet aussi l'upload d'evidence au niveau du `testRunId`, cela peut
   être fait en complément, jamais à la place des pièces jointes Jira visibles sur la Test
   Execution.
7. Ne jamais annoncer que les artefacts sont "visibles dans l'exécution" sans preuve brute du
   canal réellement utilisé :
   - pour des pièces jointes Jira, preuve via la liste `fields.attachment` du ticket ;
   - pour de l'evidence Xray run-level, preuve via le retour brut de l'outil `upload_evidence`.
8. Si aucun outil MCP n'expose l'ajout de pièces jointes Jira sur le ticket d'exécution, l'agent en
   charge (Automation Developer en nominal, Publisher en fallback) doit répondre `BLOCKED` ou
   utiliser un chemin outillé explicitement autorisé pour appeler l'API Jira REST, avec preuve brute
   des fichiers attachés.

## G. Contrat rapide QA Test Designer -> Publisher Jira Xray

Pour accelerer le workflow `create_xray_test` tout en conservant un controle strict sur
`.github/agents/examples/xray-create-test-golden.json`, le handoff entre `QA Test Designer` et
`Publisher Jira Xray` doit utiliser DEUX fichiers dans `.agent-tmp` :

Rappel d'execution Publisher pour `create_xray_test` : l'outil MCP a appeler est `creer_test_xray_avec_les_steps`, pas `create_test`.

Mise a jour workflow deterministe:
- Pour l'operation `createxraytest`, le chemin canonique de publication est le script local
   `node scripts/inject-xray-test.js --file <artifactPath>`.
- Tant que ce script est disponible dans le repository, il est prioritaire sur les appels MCP de creation directe.
- L'appel MCP `creer_test_xray_avec_les_steps` reste un mecanisme secondaire de diagnostic/contournement,
   pas le chemin nominal.
- La preuve minimale de succes doit contenir `ok: true`, `issueKey`, `issueBrowseUrl`, `stepCount > 0`,
   puis une verification `get_test_steps(issueIdOrKey=<issueKey>)`.

1. l'artefact metier principal, par exemple `.agent-tmp/xray-test-<slug>.json`
2. un manifeste de handoff, par exemple `.agent-tmp/xray-publish-ready-<slug>.json`

Le manifeste est la preuve compacte que le QA Test Designer a deja aligne l'artefact sur le
golden file. Il doit contenir au minimum :

```json
{
   "operation": "publish_xray_artifact",
   "artifactPath": ".agent-tmp/xray-test-<slug>.json",
   "sourceOperation": "create_xray_test",
   "goldenReference": ".github/agents/examples/xray-create-test-golden.json",
   "descriptionTemplate": "simple-3-lines",
   "expectedStepCount": 6,
   "qaChecks": {
      "goldenCompared": true,
      "descriptionValidated": true,
      "stepsInNativeArray": true,
      "requiredFieldsReady": true
   },
   "status": "READY_TO_PUBLISH"
}
```

Regles :
- Le `QA Test Designer` doit produire ce manifeste en meme temps que l'artefact `create_xray_test`.
- Le `Publisher Jira Xray` peut utiliser ce manifeste pour eviter une relecture large du contexte.
- Avec ce manifeste, le Publisher ne refait PAS une analyse complete du besoin ; il fait seulement
   des controles rapides et mecaniques :
   - le manifeste existe et `status = READY_TO_PUBLISH`
   - `artifactPath` existe et pointe vers un JSON lisible
   - `sourceOperation = create_xray_test`
   - `expectedStepCount` correspond au nombre reel de `steps`
   - `description` suit bien le template simple `Objectif` / `Preconditions` / `Resultat attendu global`
- Si le manifeste est absent, incomplet, ou contradictoire avec l'artefact, le Publisher revient
   au mode lent/sur de validation complete et peut repondre `NEEDS_REVIEW`.
- Le manifeste n'autorise JAMAIS le Publisher a inventer des champs ; il accelere seulement le
   handoff QA -> publication.
