"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateXrayConnection = validateXrayConnection;
exports.validateConnections = validateConnections;
const issues_1 = require("./issues");
const graphql_1 = require("../xray/graphql");
/**
 * Validates Xray GraphQL connectivity with a lightweight query.
 */
async function validateXrayConnection() {
    await (0, graphql_1.xrayGql)(`query ValidateXrayConnection {
      getTests(limit: 1) {
        results {
          issueId
        }
      }
    }`);
}
/**
 * Validates both Jira and Xray connectivity using the active runtime config.
 */
async function validateConnections() {
    await (0, issues_1.validateJiraConnection)();
    await validateXrayConnection();
}
