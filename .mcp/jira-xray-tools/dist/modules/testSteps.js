"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.addTestStep = addTestStep;
exports.addTestSteps = addTestSteps;
exports.getTestSteps = getTestSteps;
exports.updateTestStep = updateTestStep;
exports.updateTestSteps = updateTestSteps;
const graphql_1 = require("../xray/graphql");
/**
 * Xray Test Steps module.
 *
 * Adds structured steps (action / data / result) directly to a Test issue's
 * native Xray "Test Details" step table, via the Xray GraphQL mutation
 * `addTestStep`. This is distinct from the issue description: steps created
 * here appear in the Xray step table, not as free text.
 */
/**
 * Adds a single step to an existing Xray Test.
 *
 * @param issueId Numeric Jira issue ID of the Test (not the issue key).
 * @param step Step content: action (required), data and result (optional).
 * @returns The created Step as returned by Xray (id, action, data, result).
 */
async function addTestStep(issueId, step) {
    const result = await (0, graphql_1.xrayGql)(`mutation AddTestStep($issueId: String!, $step: CreateStepInput!) {
      addTestStep(issueId: $issueId, step: $step) {
        id
        action
        data
        result
      }
    }`, {
        issueId,
        step: {
            action: step.action,
            ...(step.data !== undefined && { data: step.data }),
            ...(step.result !== undefined && { result: step.result }),
        },
    });
    return result.addTestStep;
}
/**
 * Adds multiple steps to an existing Xray Test, in order.
 *
 * Steps are added sequentially (not in parallel) so that they are appended
 * to the Test's step table in the given order.
 *
 * @param issueId Numeric Jira issue ID of the Test (not the issue key).
 * @param steps Ordered list of steps to add.
 * @returns The list of created Steps as returned by Xray.
 */
async function addTestSteps(issueId, steps) {
    const created = [];
    for (const step of steps) {
        const result = await addTestStep(issueId, step);
        created.push(result);
    }
    return created;
}

/**
 * Reads the native Xray steps (id/action/data/result) of an existing Test,
 * via the `getTest` GraphQL query. Needed to discover step ids before
 * updating a specific step with `updateTestStep`.
 *
 * @param issueId Numeric Jira issue ID of the Test (not the issue key).
 * @returns The ordered list of Steps as returned by Xray.
 */
async function getTestSteps(issueId) {
    const result = await (0, graphql_1.xrayGql)(`query GetTest($issueId: String) {
      getTest(issueId: $issueId) {
        issueId
        steps {
          id
          action
          data
          result
        }
      }
    }`, { issueId });
    return result.getTest?.steps ?? [];
}

/**
 * Updates a single existing Step in place (action/data/result), via the
 * Xray GraphQL mutation `updateTestStep`. Only the id of the Step is needed
 * (no issueId), as Step ids are globally unique in Xray.
 *
 * @param stepId The id of the Step to update (obtained via getTestSteps).
 * @param step Partial content to update: action, data and/or result.
 * @returns Any warnings returned by Xray for this update.
 */
async function updateTestStep(stepId, step) {
    const result = await (0, graphql_1.xrayGql)(`mutation UpdateTestStep($stepId: String!, $step: UpdateStepInput!) {
      updateTestStep(stepId: $stepId, step: $step) {
        warnings
      }
    }`, {
        stepId,
        step: {
            ...(step.action !== undefined && { action: step.action }),
            ...(step.data !== undefined && { data: step.data }),
            ...(step.result !== undefined && { result: step.result }),
        },
    });
    return { stepId, warnings: result.updateTestStep?.warnings ?? [] };
}

/**
 * Updates multiple existing Steps in place, sequentially.
 *
 * @param updates Ordered list of { stepId, action?, data?, result? } entries.
 * @returns The list of per-step update results (with any warnings).
 */
async function updateTestSteps(updates) {
    const results = [];
    for (const update of updates) {
        const result = await updateTestStep(update.stepId, update);
        results.push(result);
    }
    return results;
}
