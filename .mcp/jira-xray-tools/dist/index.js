"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const path = __importStar(require("path"));
const config_1 = require("./config");
const issues_1 = require("./modules/issues");
const tests_1 = require("./modules/tests");
const testExecutions_1 = require("./modules/testExecutions");
const testRuns_1 = require("./modules/testRuns");
const evidence_1 = require("./modules/evidence");
/**
 * Example orchestrator.
 *
 * This file demonstrates how the smaller Jira and Xray modules fit together in
 * a full workflow. It is intentionally imperative so the order of operations is
 * easy to follow and adapt.
 */
/**
 * End-to-end example flow:
 *
 * 1. Create a regular Jira issue (e.g. a Bug or Story)
 * 2. Create a Test Execution issue
 * 3. Link the regular issue to the Test Execution
 * 4. Create two Test issues
 * 5. Add both tests to the Test Execution
 * 6. Retrieve each test run and upload evidence files to them
 *
 * Adapt this script to your own needs by calling the individual
 * module functions directly.
 */
async function main() {
    (0, config_1.initializeConfigFromEnv)();
    const projectKey = config_1.config.jira.projectKey;
    // ── Step 1: Create a regular Jira issue ─────────────────────────────────────
    console.log("Creating Jira issue...");
    const jiraIssue = await (0, issues_1.createIssue)({
        projectKey,
        issueTypeName: "Historia",
        summary: "Login button not responding on mobile",
        description: "Steps to reproduce: open the app on iOS 17, tap Login.",
    });
    console.log(`  Created issue: ${jiraIssue.key}`);
    // ── Step 2: Create a Test Execution ─────────────────────────────────────────
    console.log("Creating Test Execution...");
    const testExecution = await (0, testExecutions_1.createTestExecution)({
        projectKey,
        summary: `Test Execution for ${jiraIssue.key}`,
        description: `Regression tests linked to ${jiraIssue.key}`,
    });
    console.log(`  Created Test Execution: ${testExecution.key}`);
    // ── Step 3: Link the issue to the Test Execution ─────────────────────────────
    console.log(`Linking ${jiraIssue.key} to ${testExecution.key}...`);
    await (0, testExecutions_1.linkIssueToTestExecution)(testExecution.key, jiraIssue.key);
    console.log("  Linked successfully.");
    // ── Step 4: Create Test issues ───────────────────────────────────────────────
    console.log("Creating Test issues...");
    const test1 = await (0, tests_1.createTest)({
        projectKey,
        summary: "Verify Login button is visible on mobile viewport",
        description: "Open the app on a device with viewport < 768px.",
    });
    const test2 = await (0, tests_1.createTest)({
        projectKey,
        summary: "Verify Login button triggers authentication flow",
        description: "Tap the Login button and confirm the auth screen appears.",
    });
    console.log(`  Created tests: ${test1.key}, ${test2.key}`);
    // ── Step 5: Add Tests to the Execution ───────────────────────────────────────
    // NOTE: Xray GraphQL requires numeric Jira issue IDs, not keys.
    console.log(`Adding tests to ${testExecution.key} (id: ${testExecution.id})...`);
    await (0, testExecutions_1.addTestsToExecution)(testExecution.id, [test1.id, test2.id]);
    console.log("  Tests added to execution.");
    // ── Step 6: Upload evidence to each test run ─────────────────────────────────
    // Replace the paths below with real files on your machine.
    const evidenceDir = path.join(__dirname, "..", "evidence");
    const evidenceForTest1 = [
        path.join(evidenceDir, "screenshot.png"),
        path.join(evidenceDir, "TEXT TEXTO.txt"),
    ];
    const evidenceForTest2 = [
        path.join(evidenceDir, "recording.mp4"),
        path.join(evidenceDir, "report.JSON"),
    ];
    // Get test run for test1 and upload its evidence
    // NOTE: getTestRun also requires numeric IDs
    console.log(`Getting test run for ${test1.key} (id: ${test1.id})...`);
    const run1 = await (0, testRuns_1.getTestRun)(testExecution.id, test1.id);
    console.log(`  Test run ID: ${run1.id}. Uploading evidence...`);
    const uploaded1 = await (0, evidence_1.uploadEvidenceBatch)(run1.id, evidenceForTest1);
    console.log(`  Uploaded ${uploaded1.length} evidence file(s) to run ${run1.id}.`);
    // Get test run for test2 and upload its evidence
    console.log(`Getting test run for ${test2.key} (id: ${test2.id})...`);
    const run2 = await (0, testRuns_1.getTestRun)(testExecution.id, test2.id);
    console.log(`  Test run ID: ${run2.id}. Uploading evidence...`);
    const uploaded2 = await (0, evidence_1.uploadEvidenceBatch)(run2.id, evidenceForTest2);
    console.log(`  Uploaded ${uploaded2.length} evidence file(s) to run ${run2.id}.`);
    // ── Summary ──────────────────────────────────────────────────────────────────
    console.log("\n── Summary ───────────────────────────────────────────────────");
    console.log(`  Jira Issue:       ${jiraIssue.key}`);
    console.log(`  Test Execution:   ${testExecution.key}`);
    console.log(`  Tests:            ${test1.key}, ${test2.key}`);
    console.log(`  Evidence run 1:   ${uploaded1.map((e) => e.filename).join(", ")}`);
    console.log(`  Evidence run 2:   ${uploaded2.map((e) => e.filename).join(", ")}`);
}
main().catch((error) => {
    console.error("Fatal error:", error?.response?.data ?? error.message);
    process.exit(1);
});
