"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createIssue = createIssue;
exports.updateIssue = updateIssue;
exports.getIssueByKey = getIssueByKey;
exports.getIssueDetails = getIssueDetails;
exports.getIssueSummary = getIssueSummary;
exports.validateJiraConnection = validateJiraConnection;
exports.listIssueTypes = listIssueTypes;
exports.buildAdfDocument = buildAdfDocument;
const axios_1 = __importDefault(require("axios"));
const config_1 = require("../config");
const jira_1 = require("../auth/jira");
/**
 * Jira issue creation module.
 *
 * This is the base building block for project-specific issue types such as
 * Test and Test Execution. Specialized modules delegate to this function.
 */
/**
 * Creates a Jira issue and returns its key, id, and self URL.
 *
 * @param fields Generic issue fields required by the Jira REST API.
 * @returns The created issue identifiers from Jira.
 */
async function createIssue(fields) {
    (0, config_1.assertConfigInitialized)();
    const projectKey = fields.projectKey ?? config_1.config.jira.projectKey;
    const body = {
        fields: {
            project: { key: projectKey },
            issuetype: { name: fields.issueTypeName },
            summary: fields.summary,
            ...(fields.description && {
                description: buildAdfDocument(fields.description),
            }),
        },
    };
    const response = await axios_1.default.post(`${config_1.config.jira.baseUrl}/rest/api/3/issue`, body, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            "Content-Type": "application/json",
            Accept: "application/json",
        },
    });
    return response.data;
}
/**
 * Updates fields on an existing Jira issue (summary and/or description).
 * Only the fields explicitly provided are changed; everything else on the
 * issue (status, steps, links, etc.) is left untouched.
 *
 * @param issueIdOrKey Jira key (for example `AIM-145`) or numeric ID.
 * @param fields Fields to update. At least one of `summary`/`description`
 * must be provided.
 */
async function updateIssue(issueIdOrKey, fields) {
    (0, config_1.assertConfigInitialized)();
    const body = {
        fields: {
            ...(fields.summary !== undefined && { summary: fields.summary }),
            ...(fields.description !== undefined && {
                description: buildAdfDocument(fields.description),
            }),
        },
    };
    await axios_1.default.put(`${config_1.config.jira.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`, body, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            "Content-Type": "application/json",
            Accept: "application/json",
        },
    });
}
/**
 * Resolves a Jira issue key to the corresponding issue reference.
 *
 * @param issueKey Human-readable Jira key, for example `MBA-29`.
 * @returns The normalized Jira issue reference.
 */
async function getIssueByKey(issueKey) {
    (0, config_1.assertConfigInitialized)();
    const response = await axios_1.default.get(`${config_1.config.jira.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            Accept: "application/json",
        },
        params: {
            fields: "summary",
        },
    });
    return {
        id: response.data.id,
        key: response.data.key,
        self: response.data.self,
    };
}
/**
 * Retrieves the full Jira issue payload for a given issue key or numeric ID.
 *
 * @param issueIdOrKey Jira key (for example `MBA-29`) or numeric ID.
 * @returns The full issue object as returned by Jira REST API.
 */
async function getIssueDetails(issueIdOrKey) {
    (0, config_1.assertConfigInitialized)();
    const response = await axios_1.default.get(`${config_1.config.jira.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            Accept: "application/json",
        },
        params: {
            fields: "*all",
            expand: "names,schema,renderedFields",
        },
    });
    return response.data;
}
/**
 * Retrieves a filtered, human-friendly Jira issue payload.
 *
 * This helper keeps only the most relevant fields for automation logs and UI.
 *
 * @param issueIdOrKey Jira key (for example `MBA-29`) or numeric ID.
 * @returns Filtered issue information with normalized primitive values.
 */
async function getIssueSummary(issueIdOrKey) {
    const issue = await getIssueDetails(issueIdOrKey);
    const fields = asRecord(issue.fields) ?? {};
    const renderedFields = asRecord(issue.renderedFields) ?? {};
    const summary = {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        projectKey: asString(asRecord(fields.project)?.key),
        issueType: asString(asRecord(fields.issuetype)?.name),
        summary: asString(fields.summary),
        description: asString(renderedFields.description) ??
            adfToText(fields.description) ??
            undefined,
        status: asString(asRecord(fields.status)?.name),
        statusCategory: asString(asRecord(asRecord(fields.status)?.statusCategory)?.name),
        priority: asString(asRecord(fields.priority)?.name),
        assignee: asString(asRecord(fields.assignee)?.displayName),
        reporter: asString(asRecord(fields.reporter)?.displayName),
        labels: asStringArray(fields.labels),
        components: asNamedArray(fields.components),
        fixVersions: asNamedArray(fields.fixVersions),
        created: asString(fields.created),
        updated: asString(fields.updated),
        resolutionDate: asString(fields.resolutiondate),
        resolution: asString(asRecord(fields.resolution)?.name),
    };
    return summary;
}
/**
 * Performs a lightweight Jira request to validate the configured credentials.
 */
async function validateJiraConnection() {
    (0, config_1.assertConfigInitialized)();
    await axios_1.default.get(`${config_1.config.jira.baseUrl}/rest/api/3/myself`, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            Accept: "application/json",
        },
    });
}
/**
 * Lists the issue types available to a given project in Jira.
 *
 * This is used by the VS Code extension to avoid free-text issue type input,
 * which is especially important for localized Jira instances.
 */
async function listIssueTypes(projectKey = config_1.config.jira.projectKey) {
    (0, config_1.assertConfigInitialized)();
    const response = await axios_1.default.get(`${config_1.config.jira.baseUrl}/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`, {
        headers: {
            Authorization: (0, jira_1.getJiraAuthHeader)(),
            Accept: "application/json",
        },
    });
    return response.data.issueTypes.filter((issueType) => !issueType.subtask);
}
/**
 * Wraps a plain text string into Atlassian Document Format (ADF)
 * as required by the Jira REST API v3.
 *
 * @param text Plain-text description.
 * @returns Minimal ADF document accepted by Jira Cloud.
 */
function buildAdfDocument(text) {
    return {
        version: 1,
        type: "doc",
        content: [
            {
                type: "paragraph",
                content: [{ type: "text", text }],
            },
        ],
    };
}
function asRecord(value) {
    return typeof value === "object" && value !== null
        ? value
        : null;
}
function asString(value) {
    return typeof value === "string" ? value : undefined;
}
function asStringArray(value) {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((item) => typeof item === "string");
}
function asNamedArray(value) {
    if (!Array.isArray(value)) {
        return [];
    }
    return value
        .map((item) => asString(asRecord(item)?.name))
        .filter((item) => Boolean(item));
}
function adfToText(value) {
    const root = asRecord(value);
    if (!root) {
        return undefined;
    }
    const text = flattenAdf(root).trim();
    return text.length > 0 ? text : undefined;
}
function flattenAdf(node) {
    if (node.type === "text" && typeof node.text === "string") {
        return node.text;
    }
    const content = Array.isArray(node.content)
        ? node.content
            .map((child) => {
            const childNode = asRecord(child);
            return childNode ? flattenAdf(childNode) : "";
        })
            .join("")
        : "";
    if (node.type === "paragraph") {
        return `${content}\n`;
    }
    return content;
}
