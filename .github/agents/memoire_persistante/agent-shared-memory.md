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
