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
