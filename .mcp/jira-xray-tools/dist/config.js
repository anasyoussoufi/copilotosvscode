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
exports.config = void 0;
exports.setConfig = setConfig;
exports.initializeConfigFromEnv = initializeConfigFromEnv;
exports.assertConfigInitialized = assertConfigInitialized;
const dotenv = __importStar(require("dotenv"));
let initialized = false;
function createEmptyConfig() {
    return {
        jira: {
            baseUrl: "",
            email: "",
            apiToken: "",
            projectKey: "",
        },
        xray: {
            clientId: "",
            clientSecret: "",
            baseUrl: "https://xray.cloud.getxray.app",
        },
    };
}
/**
 * Loads a required environment variable and throws early when it is missing.
 *
 * Failing fast here keeps runtime errors close to startup instead of surfacing
 * later during API calls.
 */
function requireEnv(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
}
/**
 * Centralized runtime configuration for Jira and Xray.
 *
 * All modules import this object instead of reading `process.env` directly,
 * which keeps configuration access consistent and validated.
 */
exports.config = createEmptyConfig();
/**
 * Replaces the active runtime configuration in-place so all modules importing
 * `config` observe the new values without needing to be reloaded.
 */
function setConfig(nextConfig) {
    exports.config.jira.baseUrl = nextConfig.jira.baseUrl.replace(/\/$/, "");
    exports.config.jira.email = nextConfig.jira.email;
    exports.config.jira.apiToken = nextConfig.jira.apiToken;
    exports.config.jira.projectKey = nextConfig.jira.projectKey;
    exports.config.xray.clientId = nextConfig.xray.clientId;
    exports.config.xray.clientSecret = nextConfig.xray.clientSecret;
    exports.config.xray.baseUrl = nextConfig.xray.baseUrl.replace(/\/$/, "");
    initialized = true;
}
/**
 * Initializes runtime configuration from the traditional `.env` mechanism used
 * by the CLI scripts.
 *
 * When run as an MCP server from VS Code extension, credentials are already in process.env
 * so dotenv.config() will not overwrite them.
 */
function initializeConfigFromEnv() {
    // Load .env file if it exists (for CLI usage), but don't fail if missing (for MCP usage)
    dotenv.config();
    const runtimeConfig = {
        jira: {
            baseUrl: requireEnv("JIRA_BASE_URL").replace(/\/$/, ""),
            email: requireEnv("JIRA_EMAIL"),
            apiToken: requireEnv("JIRA_API_TOKEN"),
            projectKey: requireEnv("JIRA_PROJECT_KEY"),
        },
        xray: {
            clientId: requireEnv("XRAY_CLIENT_ID"),
            clientSecret: requireEnv("XRAY_CLIENT_SECRET"),
            baseUrl: "https://xray.cloud.getxray.app",
        },
    };
    setConfig(runtimeConfig);
    return runtimeConfig;
}
/**
 * Ensures runtime configuration has been initialized before any network call is made.
 */
function assertConfigInitialized() {
    if (!initialized) {
        throw new Error("Runtime configuration has not been initialized. Use .env for CLI or configure credentials in the VS Code extension.");
    }
}
