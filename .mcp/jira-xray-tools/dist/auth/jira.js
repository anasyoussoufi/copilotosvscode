"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getJiraAuthHeader = getJiraAuthHeader;
const config_1 = require("../config");
/**
 * Jira authentication helpers.
 *
 * Jira Cloud uses Basic Auth with the Atlassian account email plus API token.
 * This module keeps the header construction in one place so every Jira request
 * uses the same format.
 */
/**
 * Returns the Authorization header value for Jira Basic Auth.
 * Format: Basic base64(email:api_token)
 *
 * @returns A value ready to be assigned to the `Authorization` header.
 */
function getJiraAuthHeader() {
    (0, config_1.assertConfigInitialized)();
    const credentials = `${config_1.config.jira.email}:${config_1.config.jira.apiToken}`;
    const encoded = Buffer.from(credentials).toString("base64");
    return `Basic ${encoded}`;
}
