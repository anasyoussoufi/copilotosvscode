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
exports.ExtensionCredentialsStore = void 0;
const vscode = __importStar(require("vscode"));
const config_1 = require("../config");
const SETTINGS_SECTION = "jiraXray";
const SECRET_JIRA_API_TOKEN = "jiraApiToken";
const SECRET_XRAY_CLIENT_ID = "xrayClientId";
const SECRET_XRAY_CLIENT_SECRET = "xrayClientSecret";
/**
 * Handles reading and writing extension configuration using VS Code settings
 * for non-sensitive values and SecretStorage for credentials.
 */
class ExtensionCredentialsStore {
    constructor(context) {
        this.context = context;
    }
    async configureInteractively() {
        const jiraBaseUrl = await promptRequired("Jira base URL", "https://your-domain.atlassian.net");
        const jiraEmail = await promptRequired("Jira email", "name@example.com");
        const jiraProjectKey = await promptRequired("Default Jira project key", "MBA");
        const jiraApiToken = await promptRequired("Jira API token", undefined, true);
        const xrayClientId = await promptRequired("Xray Client ID", undefined, true);
        const xrayClientSecret = await promptRequired("Xray Client Secret", undefined, true);
        const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION);
        await configuration.update("jiraBaseUrl", jiraBaseUrl.replace(/\/$/, ""), vscode.ConfigurationTarget.Global);
        await configuration.update("jiraEmail", jiraEmail, vscode.ConfigurationTarget.Global);
        await configuration.update("jiraProjectKey", jiraProjectKey, vscode.ConfigurationTarget.Global);
        await this.context.secrets.store(SECRET_JIRA_API_TOKEN, jiraApiToken);
        await this.context.secrets.store(SECRET_XRAY_CLIENT_ID, xrayClientId);
        await this.context.secrets.store(SECRET_XRAY_CLIENT_SECRET, xrayClientSecret);
        const runtimeConfig = {
            jira: {
                baseUrl: jiraBaseUrl.replace(/\/$/, ""),
                email: jiraEmail,
                apiToken: jiraApiToken,
                projectKey: jiraProjectKey,
            },
            xray: {
                clientId: xrayClientId,
                clientSecret: xrayClientSecret,
                baseUrl: "https://xray.cloud.getxray.app",
            },
        };
        (0, config_1.setConfig)(runtimeConfig);
        return runtimeConfig;
    }
    async load() {
        const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION);
        const jiraBaseUrl = configuration.get("jiraBaseUrl")?.trim();
        const jiraEmail = configuration.get("jiraEmail")?.trim();
        const jiraProjectKey = configuration.get("jiraProjectKey")?.trim();
        const jiraApiToken = await this.context.secrets.get(SECRET_JIRA_API_TOKEN);
        const xrayClientId = await this.context.secrets.get(SECRET_XRAY_CLIENT_ID);
        const xrayClientSecret = await this.context.secrets.get(SECRET_XRAY_CLIENT_SECRET);
        if (!jiraBaseUrl ||
            !jiraEmail ||
            !jiraProjectKey ||
            !jiraApiToken ||
            !xrayClientId ||
            !xrayClientSecret) {
            return null;
        }
        const runtimeConfig = {
            jira: {
                baseUrl: jiraBaseUrl.replace(/\/$/, ""),
                email: jiraEmail,
                apiToken: jiraApiToken,
                projectKey: jiraProjectKey,
            },
            xray: {
                clientId: xrayClientId,
                clientSecret: xrayClientSecret,
                baseUrl: "https://xray.cloud.getxray.app",
            },
        };
        (0, config_1.setConfig)(runtimeConfig);
        return runtimeConfig;
    }
    async getJiraApiToken() {
        const token = await this.context.secrets.get(SECRET_JIRA_API_TOKEN);
        if (!token) {
            throw new Error("Jira API token is not configured. Please run 'Jira Xray: Configure Credentials'.");
        }
        return token;
    }
    async getXrayClientId() {
        const clientId = await this.context.secrets.get(SECRET_XRAY_CLIENT_ID);
        if (!clientId) {
            throw new Error("Xray Client ID is not configured. Please run 'Jira Xray: Configure Credentials'.");
        }
        return clientId;
    }
    async getXrayClientSecret() {
        const secret = await this.context.secrets.get(SECRET_XRAY_CLIENT_SECRET);
        if (!secret) {
            throw new Error("Xray Client Secret is not configured. Please run 'Jira Xray: Configure Credentials'.");
        }
        return secret;
    }
}
exports.ExtensionCredentialsStore = ExtensionCredentialsStore;
async function promptRequired(placeHolder, value, password = false) {
    const result = await vscode.window.showInputBox({
        placeHolder,
        value,
        password,
        ignoreFocusOut: true,
        validateInput: (input) => {
            return input.trim().length > 0 ? null : "This field is required.";
        },
    });
    if (!result || result.trim().length === 0) {
        throw new Error(`Input cancelled or empty: ${placeHolder}`);
    }
    return result.trim();
}
