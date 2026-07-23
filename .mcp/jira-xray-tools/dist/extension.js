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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const config_1 = require("./config");
const credentials_1 = require("./extension/credentials");
const flows_1 = require("./application/flows");
const issues_1 = require("./modules/issues");
let outputChannel;
let credentialsStore;
/**
 * Minimal VS Code extension bootstrap.
 *
 * This first iteration registers commands that mirror the CLI commands and use
 * simple InputBox/OpenDialog prompts. SecretStorage and richer UI arrive in the
 * next phase.
 */
function activate(context) {
    outputChannel = vscode.window.createOutputChannel("Jira Xray");
    credentialsStore = new credentials_1.ExtensionCredentialsStore(context);
    context.subscriptions.push(outputChannel);
    void credentialsStore.load();
    // Internal commands to expose credentials to MCP server
    context.subscriptions.push(vscode.commands.registerCommand("jiraXray.getJiraToken", async () => {
        if (!credentialsStore) {
            throw new Error("Credentials store is not available.");
        }
        return await credentialsStore.getJiraApiToken();
    }), vscode.commands.registerCommand("jiraXray.getXrayClientId", async () => {
        if (!credentialsStore) {
            throw new Error("Credentials store is not available.");
        }
        return await credentialsStore.getXrayClientId();
    }), vscode.commands.registerCommand("jiraXray.getXrayClientSecret", async () => {
        if (!credentialsStore) {
            throw new Error("Credentials store is not available.");
        }
        return await credentialsStore.getXrayClientSecret();
    }));
    context.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider("jiraXray.mcpProvider", {
        provideMcpServerDefinitions: () => {
            // Use the extension host Node binary so the bundled server can always be started.
            const server = new vscode.McpStdioServerDefinition("Jira Xray Tools MCP", process.execPath, [vscode.Uri.joinPath(context.extensionUri, "dist", "mcp.js").fsPath]);
            return [server];
        },
        resolveMcpServerDefinition: async (server) => {
            if (!(server instanceof vscode.McpStdioServerDefinition)) {
                return server;
            }
            const configuration = vscode.workspace.getConfiguration("jiraXray");
            const jiraBaseUrl = configuration.get("jiraBaseUrl")?.trim() ?? "";
            const jiraEmail = configuration.get("jiraEmail")?.trim() ?? "";
            const jiraProjectKey = configuration.get("jiraProjectKey")?.trim() ?? "";
            const jiraApiToken = await context.secrets.get("jiraApiToken");
            const xrayClientId = await context.secrets.get("xrayClientId");
            const xrayClientSecret = await context.secrets.get("xrayClientSecret");
            // Preserve existing environment variables and add our credentials
            const envVars = {};
            // Copy over all existing env vars
            for (const [key, value] of Object.entries(process.env)) {
                if (value !== undefined) {
                    envVars[key] = value;
                }
            }
            // Add/override with our credentials
            if (jiraBaseUrl)
                envVars.JIRA_BASE_URL = jiraBaseUrl;
            if (jiraEmail)
                envVars.JIRA_EMAIL = jiraEmail;
            if (jiraApiToken)
                envVars.JIRA_API_TOKEN = jiraApiToken;
            if (jiraProjectKey)
                envVars.JIRA_PROJECT_KEY = jiraProjectKey;
            if (xrayClientId)
                envVars.XRAY_CLIENT_ID = xrayClientId;
            if (xrayClientSecret)
                envVars.XRAY_CLIENT_SECRET = xrayClientSecret;
            server.env = envVars;
            return server;
        },
    }));
    context.subscriptions.push(vscode.commands.registerCommand("jiraXray.configureCredentials", async () => {
        await runCommand("configureCredentials", async () => {
            if (!credentialsStore) {
                throw new Error("Credentials store is not available.");
            }
            await credentialsStore.configureInteractively();
            vscode.window.showInformationMessage("Jira Xray credentials configured.");
            logJson({ command: "configureCredentials", ok: true });
        });
    }), vscode.commands.registerCommand("jiraXray.testConnection", async () => {
        await runCommand("testConnection", async () => {
            await ensureConfigured();
            await (0, flows_1.testConnectionFlow)();
            vscode.window.showInformationMessage("Jira and Xray connections are valid.");
            logJson({ command: "testConnection", ok: true });
        });
    }), vscode.commands.registerCommand("jiraXray.createIssue", async () => {
        await runCommand("createIssue", async () => {
            await ensureConfigured();
            const projectKey = await promptProjectKey();
            const issueTypeName = await promptIssueType(projectKey);
            const summary = await promptRequired("Issue summary");
            const description = await promptOptional("Issue description (optional)");
            const issue = await (0, flows_1.createIssueFlow)({
                issueTypeName,
                summary,
                description,
                projectKey,
            });
            vscode.window.showInformationMessage(`Created issue ${issue.key}`);
            logJson({ command: "createIssue", issue });
        });
    }), vscode.commands.registerCommand("jiraXray.createTest", async () => {
        await runCommand("createTest", async () => {
            await ensureConfigured();
            const summary = await promptRequired("Test summary");
            const description = await promptOptional("Test description (optional)");
            const projectKey = await promptProjectKey();
            const test = await (0, flows_1.createTestFlow)({ summary, description, projectKey });
            vscode.window.showInformationMessage(`Created test ${test.key}`);
            logJson({ command: "createTest", test });
        });
    }), vscode.commands.registerCommand("jiraXray.createTestExecution", async () => {
        await runCommand("createTestExecution", async () => {
            await ensureConfigured();
            const summary = await promptRequired("Test Execution summary");
            const description = await promptOptional("Test Execution description (optional)");
            const projectKey = await promptProjectKey();
            const testExecution = await (0, flows_1.createTestExecutionFlow)({
                summary,
                description,
                projectKey,
            });
            vscode.window.showInformationMessage(`Created Test Execution ${testExecution.key}`);
            logJson({ command: "createTestExecution", testExecution });
        });
    }), vscode.commands.registerCommand("jiraXray.linkIssueToTestExecution", async () => {
        await runCommand("linkIssueToTestExecution", async () => {
            await ensureConfigured();
            const testExecutionKey = await promptRequired("Test Execution key");
            const issueKey = await promptRequired("Issue key to link");
            const linkTypeName = (await promptOptional("Link type name (optional, default: Test)")) ??
                "Test";
            await (0, flows_1.linkIssueToTestExecutionFlow)({
                testExecutionKey,
                issueKey,
                linkTypeName,
            });
            vscode.window.showInformationMessage(`Linked ${issueKey} to ${testExecutionKey}`);
            logJson({
                command: "linkIssueToTestExecution",
                testExecutionKey,
                issueKey,
                linkTypeName,
            });
        });
    }), vscode.commands.registerCommand("jiraXray.addTestsToExecution", async () => {
        await runCommand("addTestsToExecution", async () => {
            await ensureConfigured();
            const testExecutionId = await promptRequired("Test Execution issue key or numeric ID");
            const testIdsRaw = await promptRequired("Comma-separated Test issue keys or numeric IDs");
            const testIds = splitCsv(testIdsRaw);
            await (0, flows_1.addTestsToExecutionFlow)({ testExecutionId, testIds });
            vscode.window.showInformationMessage(`Added ${testIds.length} test(s) to ${testExecutionId}`);
            logJson({ command: "addTestsToExecution", testExecutionId, testIds });
        });
    }), vscode.commands.registerCommand("jiraXray.getTestRun", async () => {
        await runCommand("getTestRun", async () => {
            await ensureConfigured();
            const testExecutionId = await promptRequired("Test Execution issue key or numeric ID");
            const testId = await promptRequired("Test issue key or numeric ID");
            const run = await (0, flows_1.getTestRunFlow)({ testExecutionId, testId });
            vscode.window.showInformationMessage(`Resolved test run ${run.id}`);
            logJson({ command: "getTestRun", testExecutionId, testId, run });
        });
    }), vscode.commands.registerCommand("jiraXray.getIssueDetails", async () => {
        await runCommand("getIssueDetails", async () => {
            await ensureConfigured();
            const issueIdOrKey = await promptRequired("Issue key or numeric ID");
            const issue = await (0, flows_1.getIssueDetailsFlow)({ issueIdOrKey });
            vscode.window.showInformationMessage(`Fetched issue ${issue.key}`);
            logJson({ command: "getIssueDetails", issueIdOrKey, issue });
        });
    }), vscode.commands.registerCommand("jiraXray.getIssueSummary", async () => {
        await runCommand("getIssueSummary", async () => {
            await ensureConfigured();
            const issueIdOrKey = await promptRequired("Issue key or numeric ID");
            const issue = await (0, flows_1.getIssueSummaryFlow)({ issueIdOrKey });
            vscode.window.showInformationMessage(`Fetched summary for ${issue.key}`);
            logJson({ command: "getIssueSummary", issueIdOrKey, issue });
        });
    }), vscode.commands.registerCommand("jiraXray.uploadEvidence", async () => {
        await runCommand("uploadEvidence", async () => {
            await ensureConfigured();
            const testRunId = await promptRequired("Xray test run ID");
            const selected = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectFolders: false,
                canSelectMany: true,
                openLabel: "Select evidence files",
            });
            if (!selected || selected.length === 0) {
                throw new Error("No files selected.");
            }
            const files = selected.map((uri) => uri.fsPath);
            const uploaded = await (0, flows_1.uploadEvidenceFlow)({ testRunId, files });
            vscode.window.showInformationMessage(`Uploaded ${uploaded.length} evidence file(s)`);
            logJson({ command: "uploadEvidence", testRunId, files, uploaded });
        });
    }));
}
function deactivate() {
    outputChannel?.dispose();
}
async function ensureConfigured() {
    if (!credentialsStore) {
        throw new Error("Credentials store is not available.");
    }
    const loaded = await credentialsStore.load();
    if (loaded) {
        return;
    }
    const selection = await vscode.window.showWarningMessage("Jira Xray credentials are not configured.", "Configure now");
    if (selection !== "Configure now") {
        throw new Error("Credentials are required to execute this command.");
    }
    await credentialsStore.configureInteractively();
}
async function runCommand(name, operation) {
    try {
        outputChannel?.appendLine(`[start] ${name}`);
        await operation();
        outputChannel?.appendLine(`[done] ${name}`);
        outputChannel?.show(true);
    }
    catch (error) {
        const message = errorMessage(error);
        outputChannel?.appendLine(`[error] ${name}: ${message}`);
        outputChannel?.show(true);
        void vscode.window.showErrorMessage(`Jira Xray: ${message}`);
    }
}
async function promptRequired(placeHolder) {
    const value = await vscode.window.showInputBox({
        placeHolder,
        ignoreFocusOut: true,
        validateInput: (input) => {
            return input.trim().length > 0 ? null : "This field is required.";
        },
    });
    if (!value || value.trim().length === 0) {
        throw new Error(`Input cancelled or empty: ${placeHolder}`);
    }
    return value.trim();
}
async function promptOptional(placeHolder) {
    const value = await vscode.window.showInputBox({
        placeHolder,
        ignoreFocusOut: true,
    });
    return value && value.trim().length > 0 ? value.trim() : undefined;
}
async function promptProjectKey() {
    const currentProjectKey = config_1.config.jira.projectKey;
    const useDefault = await vscode.window.showQuickPick([
        {
            label: `Use default project (${currentProjectKey})`,
            value: currentProjectKey,
        },
        {
            label: "Use a different project key",
            value: "__custom__",
        },
    ], {
        placeHolder: "Select the Jira project to use",
        ignoreFocusOut: true,
    });
    if (!useDefault) {
        throw new Error("Project selection cancelled.");
    }
    if (useDefault.value !== "__custom__") {
        return useDefault.value;
    }
    return promptRequired("Project key override");
}
async function promptIssueType(projectKey) {
    const issueTypes = await (0, issues_1.listIssueTypes)(projectKey);
    if (issueTypes.length === 0) {
        throw new Error(`No issue types available for project ${projectKey ?? config_1.config.jira.projectKey}.`);
    }
    const selected = await vscode.window.showQuickPick(issueTypes.map((issueType) => ({
        label: issueType.name,
        description: issueType.untranslatedName && issueType.untranslatedName !== issueType.name
            ? issueType.untranslatedName
            : undefined,
        detail: issueType.description,
        value: issueType.name,
    })), {
        placeHolder: "Select the Jira issue type",
        ignoreFocusOut: true,
    });
    if (!selected) {
        throw new Error("Issue type selection cancelled.");
    }
    return selected.value;
}
function splitCsv(value) {
    const items = value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    if (items.length === 0) {
        throw new Error("Expected at least one comma-separated value.");
    }
    return items;
}
function logJson(payload) {
    outputChannel?.appendLine(JSON.stringify(payload, null, 2));
}
function errorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
}
