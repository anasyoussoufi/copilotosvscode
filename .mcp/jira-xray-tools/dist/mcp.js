"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const mcp_js_1 = require("@modelcontextprotocol/sdk/server/mcp.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const zod_1 = require("zod");
const config_1 = require("./config");
const flows_1 = require("./application/flows");
let isConfigInitialized = false;
function ensureConfigInitialized() {
    if (isConfigInitialized) {
        return;
    }
    try {
        (0, config_1.initializeConfigFromEnv)();
        isConfigInitialized = true;
    }
    catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        throw new Error(`[Jira Xray MCP] Credentials not configured. Please run the command "Jira Xray: Configure Credentials" in VS Code first. Error: ${errorMsg}`);
    }
}
function toTextResult(payload) {
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify(payload, null, 2),
            },
        ],
    };
}
const server = new mcp_js_1.McpServer({
    name: "jira-xray-tools-mcp",
    version: "1.2.0",
});
server.tool("configure_credentials", "Instructions to configure Jira and Xray credentials. Run 'Jira Xray: Configure Credentials' in VS Code Command Palette.", {}, async () => {
    return toTextResult({
        instructions: "Please run the following command in VS Code to configure your Jira and Xray credentials:",
        command: "Jira Xray: Configure Credentials",
        note: "You can open the command palette with Cmd+Shift+P (Mac) or Ctrl+Shift+P (Windows/Linux) and search for this command.",
        requiredFields: [
            "Jira base URL (e.g., https://your-domain.atlassian.net)",
            "Jira email",
            "Jira API token",
            "Jira project key",
            "Xray Client ID",
            "Xray Client Secret",
        ],
    });
});
server.tool("test_connection", "Validate Jira and Xray credentials from environment variables.", {}, async () => {
    ensureConfigInitialized();
    await (0, flows_1.testConnectionFlow)();
    return toTextResult({ ok: true });
});
server.tool("get_issue_details", "Get complete Jira issue details by key or numeric id.", {
    issueIdOrKey: zod_1.z.string().min(1),
}, async ({ issueIdOrKey }) => {
    ensureConfigInitialized();
    const issue = await (0, flows_1.getIssueDetailsFlow)({ issueIdOrKey });
    return toTextResult(issue);
});
server.tool("get_issue_summary", "Get a filtered Jira issue summary by key or numeric id.", {
    issueIdOrKey: zod_1.z.string().min(1),
}, async ({ issueIdOrKey }) => {
    ensureConfigInitialized();
    const issue = await (0, flows_1.getIssueSummaryFlow)({ issueIdOrKey });
    return toTextResult(issue);
});
server.tool("create_issue", "Create a Jira issue in the configured project or an explicit project key.", {
    issueTypeName: zod_1.z.string().min(1),
    summary: zod_1.z.string().min(1),
    description: zod_1.z.string().optional(),
    projectKey: zod_1.z.string().optional(),
}, async ({ issueTypeName, summary, description, projectKey }) => {
    ensureConfigInitialized();
    const issue = await (0, flows_1.createIssueFlow)({ issueTypeName, summary, description, projectKey });
    return toTextResult(issue);
});
server.tool("update_issue", "Update summary and/or description of an existing Jira issue (any type, including Xray Tests). Does not touch Xray steps; use add_test_steps for that.", {
    issueIdOrKey: zod_1.z.string().min(1),
    summary: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
}, async ({ issueIdOrKey, summary, description }) => {
    ensureConfigInitialized();
    const result = await (0, flows_1.updateIssueFlow)({ issueIdOrKey, summary, description });
    return toTextResult(result);
});
server.tool("create_test", "Create an Xray Test issue. Optionally accepts a 'steps' array to populate the native Xray step table (action/data/result) instead of only the free-text description.", {
    summary: zod_1.z.string().min(1),
    description: zod_1.z.string().optional(),
    projectKey: zod_1.z.string().optional(),
    steps: zod_1.z
        .array(zod_1.z.object({
        action: zod_1.z.string().min(1),
        data: zod_1.z.string().optional(),
        result: zod_1.z.string().optional(),
    }))
        .optional(),
}, async ({ summary, description, projectKey, steps }) => {
    ensureConfigInitialized();
    const test = await (0, flows_1.createTestFlow)({ summary, description, projectKey, steps });
    return toTextResult(test);
});
server.tool("creer_test_xray_avec_les_steps", "Creer un ticket Test Xray et ses steps natives (action/data/result) dans le meme appel.", {
    summary: zod_1.z.string().min(1),
    description: zod_1.z.string().optional(),
    projectKey: zod_1.z.string().optional(),
    steps: zod_1.z
        .array(zod_1.z.object({
        action: zod_1.z.string().min(1),
        data: zod_1.z.string().optional(),
        result: zod_1.z.string().optional(),
    }))
        .min(1),
}, async ({ summary, description, projectKey, steps }) => {
    ensureConfigInitialized();
    const test = await (0, flows_1.createTestFlow)({ summary, description, projectKey, steps });
    return toTextResult(test);
});
server.tool("add_test_steps", "Add one or more structured steps (action/data/result) to an existing Xray Test's native step table, identified by issue key or numeric id.", {
    issueIdOrKey: zod_1.z.string().min(1),
    steps: zod_1.z
        .array(zod_1.z.object({
        action: zod_1.z.string().min(1),
        data: zod_1.z.string().optional(),
        result: zod_1.z.string().optional(),
    }))
        .min(1),
}, async ({ issueIdOrKey, steps }) => {
    ensureConfigInitialized();
    const result = await (0, flows_1.addTestStepsFlow)({ issueIdOrKey, steps });
    return toTextResult(result);
});
server.tool("get_test_steps", "Get the native Xray steps (id/action/data/result) of an existing Test, identified by issue key or numeric id. Use this to discover step ids before calling update_test_steps.", {
    issueIdOrKey: zod_1.z.string().min(1),
}, async ({ issueIdOrKey }) => {
    ensureConfigInitialized();
    const result = await (0, flows_1.getTestStepsFlow)({ issueIdOrKey });
    return toTextResult(result);
});
server.tool("update_test_steps", "Update one or more existing steps of an Xray Test's native step table in place (action/data/result), identified by step id (from get_test_steps). Use this to rewrite a step's 'data' field with ${parameter} placeholders for variabilization, without adding new steps.", {
    updates: zod_1.z
        .array(zod_1.z.object({
        stepId: zod_1.z.string().min(1),
        action: zod_1.z.string().optional(),
        data: zod_1.z.string().optional(),
        result: zod_1.z.string().optional(),
    }))
        .min(1),
}, async ({ updates }) => {
    ensureConfigInitialized();
    const result = await (0, flows_1.updateTestStepsFlow)({ updates });
    return toTextResult(result);
});
server.tool("create_test_execution", "Create an Xray Test Execution issue.", {
    summary: zod_1.z.string().min(1),
    description: zod_1.z.string().optional(),
    projectKey: zod_1.z.string().optional(),
}, async ({ summary, description, projectKey }) => {
    ensureConfigInitialized();
    const testExecution = await (0, flows_1.createTestExecutionFlow)({ summary, description, projectKey });
    return toTextResult(testExecution);
});
server.tool("link_issue_to_test_execution", "Link a Jira issue to an Xray Test Execution.", {
    testExecutionKey: zod_1.z.string().min(1),
    issueKey: zod_1.z.string().min(1),
    linkTypeName: zod_1.z.string().optional(),
}, async ({ testExecutionKey, issueKey, linkTypeName }) => {
    ensureConfigInitialized();
    await (0, flows_1.linkIssueToTestExecutionFlow)({ testExecutionKey, issueKey, linkTypeName });
    return toTextResult({ ok: true, testExecutionKey, issueKey, linkTypeName: linkTypeName ?? "Test" });
});
server.tool("add_tests_to_execution", "Add tests to a Test Execution using issue keys or numeric issue ids.", {
    testExecutionId: zod_1.z.string().min(1),
    testIds: zod_1.z.array(zod_1.z.string().min(1)).min(1),
}, async ({ testExecutionId, testIds }) => {
    ensureConfigInitialized();
    await (0, flows_1.addTestsToExecutionFlow)({ testExecutionId, testIds });
    return toTextResult({ ok: true, testExecutionId, testIds });
});
server.tool("get_test_run", "Get an Xray test run for a Test Execution and a Test.", {
    testExecutionId: zod_1.z.string().min(1),
    testId: zod_1.z.string().min(1),
}, async ({ testExecutionId, testId }) => {
    ensureConfigInitialized();
    const run = await (0, flows_1.getTestRunFlow)({ testExecutionId, testId });
    return toTextResult(run);
});
server.tool("upload_evidence", "Upload evidence files to an Xray test run.", {
    testRunId: zod_1.z.string().min(1),
    files: zod_1.z.array(zod_1.z.string().min(1)).min(1),
}, async ({ testRunId, files }) => {
    ensureConfigInitialized();
    const uploaded = await (0, flows_1.uploadEvidenceFlow)({ testRunId, files });
    return toTextResult(uploaded);
});
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
}
main().catch((error) => {
    console.error("MCP server fatal error:", error?.response?.data ?? error?.message ?? error);
    process.exit(1);
});
