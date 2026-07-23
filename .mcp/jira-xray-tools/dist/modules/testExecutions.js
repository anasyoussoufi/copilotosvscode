"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTestExecution = createTestExecution;
exports.linkIssueToTestExecution = linkIssueToTestExecution;
exports.addTestsToExecution = addTestsToExecution;
const axios_1 = __importDefault(require("axios"));
const config_1 = require("../config");
const jira_1 = require("../auth/jira");
const graphql_1 = require("../xray/graphql");
const issues_1 = require("./issues");
/**
 * Xray Test Execution module.
 *
 * Test Executions are created in Jira and then enriched through Xray GraphQL
 * operations such as adding Test issues.
 */
/**
 * Creates an Xray Test Execution issue in Jira.
 *
 * @param options Test Execution issue data.
 * @returns The created Jira issue identifiers.
 */
async function createTestExecution(options) {
    return (0, issues_1.createIssue)({
        issueTypeName: "Test Execution",
        summary: options.summary,
        description: options.description,
        projectKey: options.projectKey,
    });
}
/**
 * Links an existing Jira issue to a Test Execution using Jira issue links.
 * The link type name may vary per Jira instance; "Test" is the Xray default.
 *
 * @param testExecutionKey Jira key of the Test Execution issue.
 * @param issueKey Jira key of the regular issue to link.
 * @param linkTypeName Jira link type display name configured in the project.
 */
async function linkIssueToTestExecution(testExecutionKey, issueKey, linkTypeName = "Test") {
    const body = {
        type: { name: linkTypeName },
        inwardIssue: { key: testExecutionKey },
        outwardIssue: { key: issueKey },
    };
    await axios_1.default.post(`${config_1.config.jira.baseUrl}/rest/api/3/issueLink`, body, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            "Content-Type": "application/json",
            Accept: "application/json",
        },
    });
}
/**
 * Adds one or more Test issues to a Test Execution via the Xray GraphQL API.
 *
 * @param testExecutionId - Numeric Jira issue ID of the Test Execution (e.g. "10082")
 * @param testIds         - Array of numeric Jira issue IDs of the Test issues
 * @throws When Xray accepts the request but no tests are added.
 */
async function addTestsToExecution(testExecutionId, testIds) {
    const result = await (0, graphql_1.xrayGql)(`mutation AddTests($teId: String!, $testIds: [String]!) {
      addTestsToTestExecution(issueId: $teId, testIssueIds: $testIds) {
        addedTests
        warning
      }
    }`, { teId: testExecutionId, testIds });
    const { addedTests, warning } = result.addTestsToTestExecution;
    if (warning) {
        console.warn(`  [Xray warning] ${warning}`);
    }
    if (!addedTests || addedTests.length === 0) {
        throw new Error(`No tests were added to execution ${testExecutionId}. They may already be linked or the IDs are invalid.`);
    }
}
