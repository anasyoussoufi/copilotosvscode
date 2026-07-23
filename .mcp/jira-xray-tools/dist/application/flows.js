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
exports.createIssueFlow = createIssueFlow;
exports.updateIssueFlow = updateIssueFlow;
exports.createTestFlow = createTestFlow;
exports.createTestExecutionFlow = createTestExecutionFlow;
exports.linkIssueToTestExecutionFlow = linkIssueToTestExecutionFlow;
exports.addTestsToExecutionFlow = addTestsToExecutionFlow;
exports.getTestRunFlow = getTestRunFlow;
exports.uploadEvidenceFlow = uploadEvidenceFlow;
exports.getIssueDetailsFlow = getIssueDetailsFlow;
exports.getIssueSummaryFlow = getIssueSummaryFlow;
exports.testConnectionFlow = testConnectionFlow;
exports.addTestStepsFlow = addTestStepsFlow;
exports.getTestStepsFlow = getTestStepsFlow;
exports.updateTestStepsFlow = updateTestStepsFlow;
const path = __importStar(require("path"));
const issues_1 = require("../modules/issues");
const health_1 = require("../modules/health");
const tests_1 = require("../modules/tests");
const testExecutions_1 = require("../modules/testExecutions");
const testRuns_1 = require("../modules/testRuns");
const evidence_1 = require("../modules/evidence");
const testSteps_1 = require("../modules/testSteps");
/**
 * Shared application layer used by both the CLI and the future VS Code
 * extension commands. These flows encapsulate orchestration while keeping
 * transport concerns out of the API modules.
 */
async function createIssueFlow(input) {
    return (0, issues_1.createIssue)(input);
}
/**
 * Updates summary and/or description on an existing Jira issue (any issue
 * type, including Xray Tests). Does not touch Xray step tables; use
 * addTestStepsFlow for that.
 */
async function updateIssueFlow(input) {
    await (0, issues_1.updateIssue)(input.issueIdOrKey, {
        summary: input.summary,
        description: input.description,
    });
    return { ok: true, issueIdOrKey: input.issueIdOrKey };
}
async function createTestFlow(input) {
    return (0, tests_1.createTest)(input);
}
/**
 * Adds one or more structured steps to an existing Xray Test's step table.
 * Accepts either a Jira issue key (e.g. "AIM-140") or a numeric issue id.
 */
async function addTestStepsFlow(input) {
    const issueId = await resolveIssueId(input.issueIdOrKey);
    const createdSteps = await (0, testSteps_1.addTestSteps)(issueId, input.steps);
    return { issueId, steps: createdSteps };
}
/**
 * Reads the native Xray steps (id/action/data/result) of an existing Test.
 * Accepts either a Jira issue key (e.g. "AIM-151") or a numeric issue id.
 */
async function getTestStepsFlow(input) {
    const issueId = await resolveIssueId(input.issueIdOrKey);
    const steps = await (0, testSteps_1.getTestSteps)(issueId);
    return { issueId, steps };
}
/**
 * Updates one or more existing Steps in place (action/data/result),
 * identified by their step id (see getTestStepsFlow to discover step ids).
 */
async function updateTestStepsFlow(input) {
    const results = await (0, testSteps_1.updateTestSteps)(input.updates);
    return { results };
}
async function createTestExecutionFlow(input) {
    return (0, testExecutions_1.createTestExecution)(input);
}
async function linkIssueToTestExecutionFlow(input) {
    await (0, testExecutions_1.linkIssueToTestExecution)(input.testExecutionKey, input.issueKey, input.linkTypeName ?? "Test");
}
async function addTestsToExecutionFlow(input) {
    const testExecutionId = await resolveIssueId(input.testExecutionId);
    const testIds = await Promise.all(input.testIds.map((testId) => resolveIssueId(testId)));
    await (0, testExecutions_1.addTestsToExecution)(testExecutionId, testIds);
}
async function getTestRunFlow(input) {
    const testExecutionId = await resolveIssueId(input.testExecutionId);
    const testId = await resolveIssueId(input.testId);
    return (0, testRuns_1.getTestRun)(testExecutionId, testId);
}
async function uploadEvidenceFlow(input) {
    const absolutePaths = input.files.map((file) => path.resolve(file));
    return (0, evidence_1.uploadEvidenceBatch)(input.testRunId, absolutePaths);
}
async function getIssueDetailsFlow(input) {
    return (0, issues_1.getIssueDetails)(input.issueIdOrKey);
}
async function getIssueSummaryFlow(input) {
    return (0, issues_1.getIssueSummary)(input.issueIdOrKey);
}
async function testConnectionFlow() {
    await (0, health_1.validateConnections)();
}
/**
 * Resolves either a numeric Jira issue ID or a Jira issue key to the numeric ID
 * required by Xray GraphQL operations.
 */
async function resolveIssueId(value) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
        return trimmed;
    }
    const issue = await (0, issues_1.getIssueByKey)(trimmed);
    return issue.id;
}
