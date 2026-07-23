"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTest = createTest;
const graphql_1 = require("../xray/graphql");
const config_1 = require("../config");
/**
 * Xray Test issue module.
 *
 * IMPORTANT: Tests must be created via Xray's own GraphQL `createTest`
 * mutation, NOT via a generic Jira REST issue creation call. Creating the
 * issue through the plain `/rest/api/3/issue` endpoint (even with
 * `issuetype: { name: "Test" }`) produces a Jira issue that Xray only
 * recognizes lazily/partially: GraphQL queries like `getTest` may return
 * sensible defaults (e.g. testType Manual/Steps), but the Jira UI's native
 * "Test Details" panel never renders because Xray never ran its own
 * initialization for that issue. Using `createTest` creates the Jira issue
 * AND initializes it as a proper Xray Test (testType, steps, panel wiring)
 * atomically in a single GraphQL call.
 */
/**
 * Creates an Xray Test issue in Jira via the Xray GraphQL `createTest`
 * mutation, optionally with structured steps in the native Xray step table.
 *
 * @param options Test issue data, optionally including `steps`.
 * @returns The created Jira/Xray Test issue identifiers (and steps, if any).
 */
async function createTest(options) {
    (0, config_1.assertConfigInitialized)();
    const projectKey = options.projectKey ?? config_1.config.jira.projectKey;
    const fields = {
        project: { key: projectKey },
        summary: options.summary,
        ...(options.description && {
            description: options.description,
        }),
    };
    const hasSteps = Boolean(options.steps && options.steps.length > 0);
    const result = await (0, graphql_1.xrayGql)(`mutation CreateTest($testType: UpdateTestTypeInput, $steps: [CreateStepInput], $jira: JSON!) {
      createTest(testType: $testType, steps: $steps, jira: $jira) {
        test {
          issueId
          testType { name kind }
          jira(fields: ["key", "summary"])
          steps { id action data result }
        }
        warnings
      }
    }`, {
        testType: { name: "Manual" },
        steps: hasSteps
            ? options.steps.map((step) => ({
                action: step.action,
                ...(step.data !== undefined && { data: step.data }),
                ...(step.result !== undefined && { result: step.result }),
            }))
            : undefined,
        jira: { fields },
    });
    const { test, warnings } = result.createTest;
    if (warnings && warnings.length > 0) {
        console.warn(`Xray createTest warnings: ${warnings.join("; ")}`);
    }
    const jiraFields = test.jira;
    return {
        id: test.issueId,
        key: jiraFields?.key,
        self: `${config_1.config.jira.baseUrl}/rest/api/3/issue/${test.issueId}`,
        ...(hasSteps && { steps: test.steps }),
    };
}

