- date: 2026-07-23
  action: created xray manual artifact for Orange HRM login
  artifact: .agent-tmp/xray-manual-connexion-orangehrm-aim-20260723.json
  projectKeyFromMCP: AIM
  blockers: none
  decisions: used MCP project key; placeholders left for URL and credentials; automationReference left empty
- date: 2026-07-23
  action: created playwright test for Orange HRM login
  file: playwright/tests/login.orangehrm.spec.ts
  blockers: none
  decisions: used environment variables via process.env; screenshots saved to playwright-report
- date: 2026-07-23
  action: attempted_publish_xray
  script: "node scripts/inject-xray-test.js --file .agent-tmp/xray-manual-connexion-orangehrm-aim-20260723.json"
  result: |
    { "ok": false, "error": "Unsupported artifact operation", "details": { "expected": ["createxraytest","create_xray_test"] } }
  blocking_reason: "inject-xray-test.js returned unsupported operation error; publication blocked until script accepts the provided artifact format or is adjusted."
  decisions: "STOP - human review required to update script or artifact format before re-attempting publication."
- date: 2026-07-23
  action: publish_xray_success
  script: "node scripts/inject-xray-test.js --file .agent-tmp/xray-manual-connexion-orangehrm-aim-20260723.json"
  result: |
    { "ok": true, "issueKey": "AIM-228", "issueId": "10814", "issueBrowseUrl": "https://aimtesting.atlassian.net/browse/AIM-228", "stepCount": 8 }
  notes: "Script patched to accept artifacts without 'operation' field; publication succeeded."
- date: 2026-07-23
  action: publish_xray_success
  artifact: .agent-tmp/xray-manual-search-leboncoin-honda-crv-2009-20260723.json
  projectKeyFromMCP: AIM
  issueKey: AIM-230
  issueId: "10816"
  issueBrowseUrl: https://aimtesting.atlassian.net/browse/AIM-230
  stepCount: 5
  blockers: none
  decisions: published via scripts/inject-xray-test.js
- date: 2026-07-23
  action: publish_xray_and_attach_execution
  artifact: .agent-tmp/xray-manual-leboncoin-honda-crv-2009-20260723T050426.json
  manifest: .agent-tmp/xray-manifest-20260723T051103.json
  issueKey: AIM-233
  issueId: "10819"
  issueBrowseUrl: https://aimtesting.atlassian.net/browse/AIM-233
  testExecutionKey: AIM-234
  testExecutionId: "10820"
  testRunId: 6a61867a9b4ae959f230252a
  uploadedFiles:
    - xray-manual-leboncoin-honda-crv-2009-20260723T050426.json
    - xray-manifest-20260723T051103.json
    - xray-inject-20260723T051103.log
  blockers: none
  decisions: published via wrapper and injected with scripts/inject-xray-test.js; evidence uploaded to test run
- 2026-07-23 | Workflow: createxraytest saucedemo manual artifact-only | Convention: schema canonique create_xray_test avec steps natifs action/data/result; sortie client JSON strict status/artifactPath/artifact/validation; aucune publication.
- 2026-07-23 | Workflow: createxraytest deterministic publish artifact .agent-tmp/xray-test-login-saucedemo.json | Outil: node scripts/inject-xray-test.js | Ticket: AIM-253 | Verification: get_test_steps=5 | Statut: READY
- 2026-07-23 | Workflow: diagnostic message Chrome MCP no-sandbox | Fait: warning Chrome indique flag --no-sandbox applique par launcher automation | Verification: .vscode/mcp.json ne force pas ce flag | Decision: non bloquant pour run local, recommander headless pour eviter UI warning et verifier navigation initiale.
- 2026-07-23 | Workflow: playwright_automate_and_publish saucedemo login AIM-253 | Conventions confirmees: execution MCP Playwright headless par steps Xray avec screenshot apres chaque step + manifest local run + publication via inject-xray-test-exection-with-artefacts.js | Echec reproductible: publication echoue si variables JIRA/XRAY absentes (Missing required environment variable JIRA_BASE_URL) ; contournement stable via source .agent-tmp/jira-xray.env avant script.
- 2026-07-23 | Workflow: playwright_automate_and_publish saucedemo | Fait: automation headless OK + publish execution OK | Test: AIM-253 | TestExecution: AIM-254 (10872) | TestRunId: 6a622e069b4ae959f2332ef3 | Evidence: 7 fichiers uploades | Statut: READYFORREVIEW

- 2026-07-23 | Workflow: hardening inject-xray-test-execution-with-artefacts | Conventions confirmees: chaque appel CLI recoit env fusionne process+mcp; validation preflight des cles JIRA/XRAY obligatoire avant premier appel | Echec reproductible: shell sans env ne casse plus si mcp.json contient env complet, sinon erreur deterministe Missing required Jira/Xray environment variables.
- 2026-07-23 | Workflow: rerun publish execution saucedemo | Fait: verification directe CLI sur AIM-256 (10874) runId 6a6235e49b4ae959f23352df + upload-evidence direct run-manifest.json OK | Statut: READYFORREVIEW
- 2026-07-23 | Workflow: issue-level attachment fix AIM-256 | Fait: 7 artefacts attaches directement sur l issue Jira AIM-256 + verification issueAttachmentCount=7 | Decision: flux corrige pour rendre visibles les preuves sur la page Test Execution et pas seulement sur le Test Run.
- 2026-07-23 | Workflow: agent customization workflow hardening | Fait: consignes mises a jour pour Automation Developer, Publisher Jira Xray, Planner et Orchestrateur | Decision: env MCP fusionne + dependances locales + verification run-level et issue-level explicitement imposees.
- 2026-07-23 | Workflow: direct MCP config linkage | Fait: scripts inject-xray-test.js et inject-xray-test-exection-with-artefacts.js lisent maintenant uniquement .vscode/mcp.json | Decision: fallback .agent-tmp/jira-xray.env retire du chemin nominal.
- 2026-07-23 | Workflow: createxraytest Saucedemo manual artifact-only (20260723) | Conventions: operation canonique create_xray_test; description template 3 lignes Objectif/Preconditions/Resultat attendu global; steps natifs stricts action/data/result; credentials explicites autorisees si fournies par demande. | Sortie: .agent-tmp/xray-test-login-saucedemo-20260723.json + manifest publish-ready associe; aucune publication executee.

- 2026-07-23 | Workflow: createxraytest publish artifact xray-test-login-saucedemo-20260723 | Outil: node scripts/inject-xray-test.js --file .agent-tmp/xray-test-login-saucedemo-20260723.json | Ticket: AIM-258 | Verification: script ok=true + issueBrowseUrl present + persistedStepCount=6 | Statut: READY

- 2026-07-23 | Workflow: playwright_automate_xray_test AIM-258 | Conventions confirmees: execution headless MCP Playwright step-par-step avec screenshot+verification; publication execution via inject-xray-test-exection-with-artefacts.js (run-level + issue-level attachments). | Echec reproductible: parse JSON CLI echoue si sortie prefixee par logs dotenv (fix applique sur tryParseJsonFromOutput).

- 2026-07-23 | Workflow: createxraytest + playwright_automate_and_publish saucedemo login | Fait: test Xray publie AIM-258 (6 steps), execution publiee AIM-260, testRunId 6a6255bf9b4ae959f233d493, uploads verifies run=9 issue=9 | Blocage: aucun | Decision: workflow complete avec validations humaines pre-approuvees.

- 2026-07-23 | Workflow: createxraytest Saucedemo manual artifact-only (requested strict output) | Sortie: .agent-tmp/xray-test-login-saucedemo-20260723.json + .agent-tmp/xray-publish-ready-login-saucedemo-20260723.json | Conventions: operation=create_xray_test, projectKey=AIM, steps action/data/result x6, publishFlow=create_then_add_steps.

- 2026-07-23 | Workflow: createxraytest deterministic 2-step publish | Outils: node scripts/create-xray-test.js + node scripts/add-xray-test-steps.js + get_test_steps | Ticket: AIM-265 (issueId 10883) | Verification: step1 ok=true testType Manual; step2 persistedStepCount=6; get_test_steps=6 | Statut: READY

- 2026-07-24 | Workflow: agent publication protocol migration Jira/Xray | Fait: consignes mises a jour pour Publisher Jira Xray, Orchestrateur, Planner, QA Test Designer, Automation Developer, Runner Reporter et TEMPLATES vers flux MCP nominal mcp_jiraxray_aqtivesolutions (create_test_from_file + create_test_execution + get_test_run + update_test_run_status + upload_evidence + jira_upload_attachment optionnel) | Blocage: aucun | Decision: scripts locaux conserves en compatibilite/diagnostic seulement, restart MCP VS Code requis avant usage nominal.
- 2026-07-24 | Workflow: createxraytest Saucedemo manual artifact-only (20260724) | Sortie: .agent-tmp/xray-test-login-saucedemo-20260724.json + .agent-tmp/xray-publish-ready-login-saucedemo-20260724.json | Conventions: projectKey=AIM, operation=create_xray_test, description template 3 lignes, steps natifs action/data/result x6, credentials explicites autorisees si fournies, publishFlow MCP jiraxray_aqtivesolutions.

- 2026-07-24 | Workflow: createxraytest + playwright_automate_and_publish saucedemo login | Fait: artefacts QA ecrits .agent-tmp/xray-test-login-saucedemo-20260724.json et .agent-tmp/xray-publish-ready-login-saucedemo-20260724.json (6 steps) | Blocage: publication MCP nominale indisponible dans cette session, outil mcp_jiraxray_aqtivesolutions_xray_create_test_from_file non chargeable via tool_search | Decision: STOP en BLOCKED sans publication ni execution pour rester conforme au protocole.

- 2026-07-24 | Workflow: createxraytest MCP nominal | Outil: mcp_jiraxray-aqti_xray_create_test_from_file + mcp_jiraxray-aqti_jira_get_issue | Ticket: AIM-268 (issueId 10887) | Verification: OK read-back Jira fields summary,status,issuetype,description.

- 2026-07-24 | Workflow: playwright_automate_xray_test AIM-268 | Conventions confirmees: execution headless step-par-step conforme artefact Xray, screenshot apres chaque step, manifest+summary generes sous .agent-tmp/playwright-run-login-saucedemo-20260724 | Echec reproductible: chaine MCP nominale mcp_jiraxray-aqti_* indisponible dans cette session (outils non exposes), publication run/evidences impossible => BLOCKED.
- date: 2026-07-24
  action: publish_xray_execution_and_upload_evidence
  artifact: .agent-tmp/playwright-run-login-saucedemo-20260724.json
  testIssueKey: AIM-273
  testIssueId: "10924"
  testExecutionKey: AIM-274
  testExecutionId: "10925"
  testRunId: 6a6357cb9b4ae959f2373d8c
  uploadedFiles:
    - .agent-tmp/screenshots/step-1-open.png
    - .agent-tmp/screenshots/step-2-username.png
    - .agent-tmp/screenshots/step-3-password.png
    - .agent-tmp/screenshots/step-4-inventory.png
    - .agent-tmp/screenshots/step-5-logout.png
  blockers: none
  decisions: "Published via MCP calls; evidence verified via get_test_run"
- date: 2026-07-24
  action: createxraytest_playwright_publish_saucedemo
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  published_test_issueKey: AIM-273
  published_test_issueId: "10924"
  testExecutionKey: AIM-274
  testExecutionId: "10925"
  testRunId: "6a6357cb9b4ae959f2373d8c"
  uploadedFiles:
    - .agent-tmp/screenshots/step-1-open.png
    - .agent-tmp/screenshots/step-2-username.png
    - .agent-tmp/screenshots/step-3-password.png
    - .agent-tmp/screenshots/step-4-inventory.png
    - .agent-tmp/screenshots/step-5-logout.png
  artifacts_generated:
    - .agent-tmp/playwright-run-login-saucedemo-20260724.json
  blockers: none
  decisions: "Test Manual créé et Test Execution exécuté; preuves téléversées sur le Test Run. Publication via MCP nominal."
- date: 2026-07-24
  action: createxraytest_mcp_publish_from_artifact
  tool: mcp_jiraxray-aqti_xray_create_test_from_file
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  issueKey: AIM-277
  issueId: "10928"
  verification_tool: mcp_jiraxray-aqti_jira_get_issue
  verification_status: confirmed
  blockers: none
- date: 2026-07-24
  action: playwright_automate_xray_test_AIM-277_execution_attempt
  artifact: .agent-tmp/playwright-run-login-saucedemo-20260724/run-manifest.json
  conventions_confirmed: "Execution MCP Playwright headless step-par-step, screenshot after each step, expected result checked for each step."
  reproducible_failure_cause: "Publication blocked in this session because tool mcp_jiraxray-aqti_xray_publish_execution_from_manifest is not exposed in available toolset."
  blockers: "MCP Jira/Xray publish tool unavailable"
- date: 2026-07-24
  action: createxraytest_playwright_publish_saucedemo_attempt
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  published_test_issueKey: AIM-277
  published_test_issueId: "10928"
  automation_manifest: .agent-tmp/playwright-run-login-saucedemo-20260724/run-manifest.json
  automation_local_result: "playwright headless 6/6 steps passed; evidences generated locally"
  blockers: "mcp_jiraxray-aqti_xray_publish_execution_from_manifest unavailable in subagent session (TOOL_UNAVAILABLE_IN_SESSION)"
  decisions: "Chain stopped after one targeted retry per anti-deviation policy; publication of execution not completed in this run."

- date: 2026-07-24
  action: createxraytest_saucedemo_manual_artifact_only
  artifacts_generated:
    - .agent-tmp/xray-test-login-saucedemo-20260724.json
    - .agent-tmp/xray-publish-ready-login-saucedemo-20260724.json
  conventions: "schema canonique create_xray_test; description template 3 lignes; steps natifs stricts action/data/result x8; publishFlow MCP mcp_jiraxray_aqtivesolutions_xray_create_test_from_file"
  blockers: none
  decisions: "No publication performed; handoff manifest ready for Publisher."
- date: 2026-07-24
  action: createxraytest_saucedemo_manual_artifact_only_6steps
  artifacts_generated:
    - .agent-tmp/xray-test-login-saucedemo-20260724.json
    - .agent-tmp/xray-publish-ready-login-saucedemo-20260724.json
  conventions: "Schema canonique create_xray_test + testType Manual; projectKey depuis MCP=AIM; description template 3 lignes; steps natifs stricts action/data/result avec 6 steps login+validation+logout; handoff expectedTool mcp_jiraxray_aqtivesolutions_xray_create_test_from_file."
  blockers: none
  decisions: "Artifact-only run complete; no Jira/Xray publication performed."
- date: 2026-07-24
  action: createxraytest_mcp_publish_from_artifact
  tool: mcp_jiraxray-aqti_xray_create_test_from_file
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  issueKey: AIM-278
  issueId: "10929"
  verification_tool: mcp_jiraxray-aqti_jira_get_issue
  verification_status: confirmed
  blockers: none
- date: 2026-07-24
  action: playwright_automate_xray_test_AIM-278_local_run
  artifact: .agent-tmp/playwright-run-login-saucedemo-20260724/run-manifest.json
  conventions_confirmed: "Execution MCP Playwright headless, screenshot apres chaque step, manifest run JSON + copie archive .agent-tmp/playwright-run-manifest-login-saucedemo-20260724.json."
  reproducible_failure_cause: "Publication impossible dans cette session: outil MCP nominal mcp_jiraxray-aqti_xray_publish_execution_from_manifest non expose dans le toolset disponible."
  blockers: "TOOL_UNAVAILABLE_IN_SESSION"
- date: 2026-07-24
  action: publish_execution_from_manifest_mcp_nominal
  tool: mcp_jiraxray-aqti_xray_publish_execution_from_manifest
  manifest: .agent-tmp/playwright-run-login-saucedemo-20260724/run-manifest.json
  testIssueKey: AIM-278
  testIssueId: "10929"
  testExecutionKey: AIM-279
  testExecutionId: "10930"
  testRunId: "6a6374ab9b4ae959f237e60d"
  verification_status: "confirmed_by_publish_tool_readback"
  blockers: none
- date: 2026-07-24
  action: createxraytest_playwright_automate_and_publish_saucedemo
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  published_test_issueKey: AIM-278
  published_test_issueId: "10929"
  testExecutionKey: AIM-279
  testExecutionId: "10930"
  testRunId: "6a6374ab9b4ae959f237e60d"
  publication_status: "ok"
  run_status: "FAILED"
  evidence_summary:
    test_run_evidence_count: 10
    jira_attachment_records_reported: 18
  blockers: "initial subagent session missing publish tool exposure; resolved via targeted publisher retry"
  decisions: "workflow completed via nominal MCP create_test_from_file then publish_execution_from_manifest with readback verification"
- date: 2026-07-24
  action: createxraytest_mcp_publish_from_artifact
  tool: mcp_jiraxray-aqti_xray_create_test_from_file
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  issueKey: AIM-280
  issueId: "10931"
  verification_tool: mcp_jiraxray-aqti_jira_get_issue
  verification_status: confirmed
  blockers: none
- date: 2026-07-24
  action: playwright_automate_xray_test_AIM-280_local_run
  conventions_confirmed: "Execution headless MCP Playwright step-by-step; screenshot PNG after each Xray step; expected result checked at each step; run-manifest + run-summary generated under .agent-tmp/playwright-run-login-saucedemo-20260724-20260724T173355."
  reproducible_failure_cause: "Nominal publish tool mcp_jiraxray-aqti_xray_publish_execution_from_manifest not exposed in current session toolset (TOOL_UNAVAILABLE_IN_SESSION)."
  blockers: "MCP publish tool unavailable"
- date: 2026-07-24
  action: createxraytest_playwright_automate_and_publish_saucedemo
  artifact: .agent-tmp/xray-test-login-saucedemo-20260724.json
  published_test_issueKey: AIM-280
  published_test_issueId: "10931"
  testExecutionKey: AIM-281
  testExecutionId: "10932"
  testRunId: "6a6387119b4ae959f23856be"
  run_status: "PASSED"
  evidence_count: 8
  jira_attachment_records_reported: 14
  blockers: "none"
  decisions: "Workflow complete via nominal MCP create_test_from_file then publish_execution_from_manifest; initial tool exposure issue in automation subagent resolved by targeted publisher retry."
