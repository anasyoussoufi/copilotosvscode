"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTestRun = getTestRun;
const graphql_1 = require("../xray/graphql");
const RETRY_DELAY_MS = 3000;
const MAX_RETRIES = 5;
/**
 * Xray test run lookup module.
 *
 * Xray creates test runs asynchronously after tests are attached to a Test
 * Execution, so this module encapsulates retry logic needed by callers.
 */
/**
 * Retrieves the test run for a specific test inside a test execution via Xray GraphQL.
 * Retries up to MAX_RETRIES times with a delay because Xray creates test runs
 * asynchronously after tests are added to an execution.
 *
 * @param testExecutionId - Numeric Jira issue ID of the Test Execution (e.g. "10082")
 * @param testId          - Numeric Jira issue ID of the Test (e.g. "10083")
 * @returns The test run object containing the run ID and current status
 */
async function getTestRun(testExecutionId, testId) {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const result = await (0, graphql_1.xrayGql)(`query GetTestRun($teIds: [String]!, $testIds: [String]!) {
        getTestRuns(testExecIssueIds: $teIds, testIssueIds: $testIds, limit: 1) {
          results {
            id
            status { name }
          }
        }
      }`, { teIds: [testExecutionId], testIds: [testId] });
        const runs = result.getTestRuns.results;
        if (runs && runs.length > 0) {
            return { id: runs[0].id, status: runs[0].status.name };
        }
        if (attempt < MAX_RETRIES) {
            console.log(`  Test run not ready yet (attempt ${attempt}/${MAX_RETRIES}), retrying in ${RETRY_DELAY_MS / 1000}s...`);
            await sleep(RETRY_DELAY_MS);
        }
    }
    throw new Error(`No test run found for execution "${testExecutionId}" and test "${testId}" ` +
        `after ${MAX_RETRIES} attempts. Verify the test was added to the execution.`);
}
/**
 * Wait helper used by the polling loop while Xray materializes a test run.
 */
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
