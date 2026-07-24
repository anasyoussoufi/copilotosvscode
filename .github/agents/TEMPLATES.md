# Templates partagés — QA Test Designer / Publisher Jira-Xray / Orchestrateur

Ce fichier est la source unique des templates à respecter par tous les agents qui créent ou
modifient des tests Xray / tickets Jira via les outils MCP `mcp_jiraxray_aqtivesolutions_*`. Il complète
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
- Si l'outil n'a pas pu être appelé (pas d'accès à `mcp_jiraxray_aqtivesolutions_*`, erreur, timeout), la
  réponse DOIT être `BLOCKED` ou `NEEDS_REVIEW` avec l'erreur exacte — jamais un succès simulé.
- Toute réponse annonçant une clé Jira (ex: `AIM-153`) doit être accompagnée du retour d'outil qui
  l'a produite. Une clé mentionnée sans appel d'outil tracé dans la même réponse est considérée
  comme une hallucination et doit être rejetée par l'orchestrateur.

## C. Vérification post-publication obligatoire (Publisher Jira Xray)

Après toute publication Jira/Xray, le Publisher DOIT enchaîner une vérification avant de déclarer
le travail terminé :

1. `xray_create_test_from_file` → s'appuyer sur le retour direct de l'outil (au minimum `ok: true`,
   `issueId`, `issueKey`) puis effectuer un read-back Jira/Xray dans le même tour si la preuve des
   steps persistées n'est pas déjà exposée.
2. `xray_create_test_execution` / `xray_get_test_run` / `xray_update_test_run_status` → citer les
   identifiants bruts produits et le statut effectivement mis à jour.
3. `jira_upload_attachment` → vérifier la présence des pièces jointes via `jira_get_issue`
   (`fields.attachment` non vide ou liste cohérente).
4. Le rapport final doit inclure la preuve de vérification en plus de l'URL et distinguer clairement
   `issueId` du test, `testExecutionIssueId`, `testExecutionKey` et `testRunId`.

## D. Diagnostic rapide en cas d'échec silencieux (steps manquantes, schéma d'outil incomplet)

Si `xray_create_test_from_file` ou un appel lié au Test Run réussit apparemment mais que la
vérification (section C) montre un écart, ou si un outil rejette le schéma attendu :

1. Appeler `mcp_jiraxray_aqtivesolutions_test_connection` pour confirmer que le MCP répond.
2. Vérifier que le serveur MCP `jiraxray_aqtivesolutions` a bien été rechargé dans VS Code.
3. Ne jamais tenter de contourner en écrivant les étapes dans `description` — ce n'est jamais
   équivalent aux steps natifs Xray.
4. Si le schéma reste périmé après ces vérifications, répondre `BLOCKED` et demander à
   l'utilisateur de recharger la fenêtre VS Code plutôt que de simuler un résultat.

## E. Rappel — limitation Dataset Xray

L'API publique Xray n'expose aucune mutation d'écriture pour les Jeu de données (Datasets) —
seules `getDataset` et `getDatasets` en lecture existent.

Conséquence :
- ne pas tenter de représenter un Dataset avec des tableaux ou mises en forme dans `description`;
- utiliser `dataset_row_proposal` dans l'artefact JSON pour les valeurs proposées;
- demander l'ajout manuel dans Jira (Test Details > Data Sets).

Ne jamais prétendre avoir créé un Dataset natif via API.

## F. Publication des résultats d'exécution et des artefacts

Quand un test a été exécuté et que l'utilisateur demande de publier le résultat avec les preuves :

1. Le chemin nominal est piloté par `Automation Developer` via la chaîne MCP suivante :
   - `mcp_jiraxray_aqtivesolutions_xray_create_test_execution`
   - `mcp_jiraxray_aqtivesolutions_xray_get_test_run`
   - `mcp_jiraxray_aqtivesolutions_xray_update_test_run_status`
   - `mcp_jiraxray_aqtivesolutions_xray_upload_evidence`
   - optionnel `mcp_jiraxray_aqtivesolutions_jira_upload_attachment`
2. Le `Runner Reporter` peut produire un manifeste JSON dans .agent-tmp avec un nom explicite,
   par exemple .agent-tmp/execution-evidence-<slug>.json, uniquement si demandé.
3. Ce manifeste doit contenir au minimum :
   - `operation: "publish_execution_evidence"`
   - `issueKey`
   - `issueId`
   - `testExecutionKey` si connu
   - `testExecutionIssueId` si connu
   - `testRunId` si connu
   - `status` (`PASSED` | `FAILED` | `INCONCLUSIVE`)
   - `duration`
   - `summary`
   - `artifacts`: tableau de chemins absolus vers les fichiers à publier
   - `reportPath`: chemin absolu du rapport principal si distinct
   - `executionNotes`: synthèse courte et factuelle
4. Le `Publisher Jira Xray` intervient uniquement en fallback explicite (blocage Automation Developer)
   et doit considérer ce manifeste comme la source de vérité pour la publication.
5. Les fichiers doivent être attachés en priorité au Test Run Xray via `xray_upload_evidence`.
6. Si un rapport doit aussi être visible sur la page Jira de la Test Execution, utiliser en complément
   `jira_upload_attachment`, jamais comme substitut au Test Run.
7. Ne jamais annoncer que les artefacts sont visibles dans l'exécution sans preuve brute du canal réellement utilisé :
   - pour l'issue Jira, preuve via `fields.attachment` du ticket ;
   - pour l'evidence Xray run-level, preuve via le retour brut de `xray_upload_evidence`.
8. Si aucun outil MCP n'expose l'ajout de pièces jointes Jira sur le ticket d'exécution, l'agent en
   charge (Automation Developer en nominal, Publisher en fallback) doit répondre `BLOCKED` ou
   utiliser un chemin outillé explicitement autorisé pour appeler l'API Jira REST, avec preuve brute.

## G. Contrat rapide QA Test Designer -> Publisher Jira Xray

Pour accélérer le workflow `create_xray_test` tout en conservant un contrôle strict sur
.github/agents/examples/xray-create-test-golden.json, le handoff entre `QA Test Designer` et
`Publisher Jira Xray` doit utiliser DEUX fichiers dans .agent-tmp :

Rappel d'exécution Publisher pour `create_xray_test` : le chemin nominal est
`mcp_jiraxray_aqtivesolutions_xray_create_test_from_file`. Les scripts locaux
`create-xray-test.js`, `add-xray-test-steps.js` et `inject-xray-test.js` ne sont plus que des
mécanismes de compatibilité ou de diagnostic.

Mise à jour workflow déterministe :
- Pour l'opération `createxraytest`, le chemin canonique de publication est maintenant l'appel MCP
  `mcp_jiraxray_aqtivesolutions_xray_create_test_from_file`.
- Le Publisher doit exiger dans la preuve minimale de succès :
  - `ok: true`
  - `issueId`
  - `issueKey`
  - une vérification Jira/Xray du ticket créé dans le même tour si nécessaire
- Le serveur MCP VS Code doit être rechargé avant toute publication nominale.

1. l'artefact métier principal, par exemple .agent-tmp/xray-test-<slug>.json
2. un manifeste de handoff, par exemple .agent-tmp/xray-publish-ready-<slug>.json

Le manifeste est la preuve compacte que le QA Test Designer a déjà aligné l'artefact sur le
golden file et qu'il accepte le flux MCP nominal. Il doit contenir au minimum :

```json
{
  "operation": "publish_xray_artifact",
  "artifactPath": ".agent-tmp/xray-test-<slug>.json",
  "sourceOperation": "create_xray_test",
  "goldenReference": ".github/agents/examples/xray-create-test-golden.json",
  "descriptionTemplate": "simple-3-lines",
  "publishFlow": "mcp_create_test_from_file",
  "publisherTool": "mcp_jiraxray_aqtivesolutions_xray_create_test_from_file",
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

Règles :
- Le `QA Test Designer` doit produire ce manifeste en même temps que l'artefact `create_xray_test`.
- Le `Publisher Jira Xray` peut utiliser ce manifeste pour éviter une relecture large du contexte.
- Avec ce manifeste, le Publisher ne refait pas une analyse complète du besoin ; il fait seulement
  des contrôles rapides et mécaniques :
  - le manifeste existe et `status = READY_TO_PUBLISH`
  - `artifactPath` existe et pointe vers un JSON lisible
  - `sourceOperation = create_xray_test`
  - `expectedStepCount` correspond au nombre réel de `steps`
  - `description` suit bien le template simple Objectif / Préconditions / Résultat attendu global
  - `publishFlow = mcp_create_test_from_file`
- Si le manifeste est absent, incomplet, ou contradictoire avec l'artefact, le Publisher revient
  au mode lent et sûr de validation complète et peut répondre `NEEDS_REVIEW`.
- Le manifeste n'autorise jamais le Publisher à inventer des champs ; il accélère seulement le
  handoff QA -> publication.
