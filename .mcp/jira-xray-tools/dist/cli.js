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
const path = __importStar(require("path"));
const config_1 = require("./config");
const flows_1 = require("./application/flows");
/**
 * Simple CLI for Jira + Xray operations.
 *
 * Commands:
 * - create-issue
 * - create-test
 * - create-test-with-steps
 * - create-test-execution
 * - link-issue
 * - add-tests
 * - get-test-steps
 * - get-issue-details
 * - get-issue-summary
 * - get-test-run
 * - test-connection
 * - upload-evidence
 */
async function main() {
    (0, config_1.initializeConfigFromEnv)();
    const [, , command, ...argv] = process.argv;
    if (!command || command === "help" || command === "--help" || command === "-h") {
        printHelp();
        return;
    }
    const flags = parseFlags(argv);
    switch (command) {
        case "create-issue": {
            const type = requiredFlag(flags, "type");
            const summary = requiredFlag(flags, "summary");
            const description = optionalFlag(flags, "description");
            const projectKey = optionalFlag(flags, "project");
            const issue = await (0, flows_1.createIssueFlow)({
                issueTypeName: type,
                summary,
                description,
                projectKey,
            });
            printJson({ command, issue });
            return;
        }
        case "create-test": {
            const summary = requiredFlag(flags, "summary");
            const description = optionalFlag(flags, "description");
            const projectKey = optionalFlag(flags, "project");
            const test = await (0, flows_1.createTestFlow)({ summary, description, projectKey });
            printJson({ command, test });
            return;
        }
        case "create-test-with-steps": {
            const artifact = parseArtifactFile(optionalFlag(flags, "artifact-file"));
            const summary = artifact?.summary ?? requiredFlag(flags, "summary");
            const description = artifact?.description ?? optionalFlag(flags, "description");
            const projectKey = artifact?.projectKey ?? optionalFlag(flags, "project");
            const steps = artifact?.steps ?? parseStepsInput(flags);
            const test = await (0, flows_1.createTestFlow)({ summary, description, projectKey, steps });
            printJson({ command, test });
            return;
        }
        case "create-test-execution": {
            const summary = requiredFlag(flags, "summary");
            const description = optionalFlag(flags, "description");
            const projectKey = optionalFlag(flags, "project");
            const testExecution = await (0, flows_1.createTestExecutionFlow)({
                summary,
                description,
                projectKey,
            });
            printJson({ command, testExecution });
            return;
        }
        case "link-issue": {
            const testExecutionKey = requiredFlag(flags, "test-exec-key");
            const issueKey = requiredFlag(flags, "issue-key");
            const linkType = optionalFlag(flags, "link-type") ?? "Test";
            await (0, flows_1.linkIssueToTestExecutionFlow)({
                testExecutionKey,
                issueKey,
                linkTypeName: linkType,
            });
            printJson({ command, ok: true, testExecutionKey, issueKey, linkType });
            return;
        }
        case "add-tests": {
            const testExecutionId = requiredFlag(flags, "test-exec-id");
            const testIds = requiredCsvFlag(flags, "test-ids");
            await (0, flows_1.addTestsToExecutionFlow)({ testExecutionId, testIds });
            printJson({ command, ok: true, testExecutionId, testIds });
            return;
        }
        case "get-test-run": {
            const testExecutionId = requiredFlag(flags, "test-exec-id");
            const testId = requiredFlag(flags, "test-id");
            const run = await (0, flows_1.getTestRunFlow)({ testExecutionId, testId });
            printJson({ command, testExecutionId, testId, run });
            return;
        }
        case "get-issue-details": {
            const issueIdOrKey = requiredFlag(flags, "issue");
            const issue = await (0, flows_1.getIssueDetailsFlow)({ issueIdOrKey });
            printJson({ command, issueIdOrKey, issue });
            return;
        }
        case "get-issue-summary": {
            const issueIdOrKey = requiredFlag(flags, "issue");
            const issue = await (0, flows_1.getIssueSummaryFlow)({ issueIdOrKey });
            printJson({ command, issueIdOrKey, issue });
            return;
        }
        case "get-test-steps": {
            const issueIdOrKey = requiredFlag(flags, "issue");
            const result = await (0, flows_1.getTestStepsFlow)({ issueIdOrKey });
            printJson({ command, issueIdOrKey, result });
            return;
        }
        case "test-connection": {
            await (0, flows_1.testConnectionFlow)();
            printJson({ command, ok: true });
            return;
        }
        case "upload-evidence": {
            const testRunId = requiredFlag(flags, "test-run-id");
            const files = requiredCsvFlag(flags, "files").map((p) => path.resolve(p));
            const uploaded = await (0, flows_1.uploadEvidenceFlow)({ testRunId, files });
            printJson({ command, testRunId, files, uploaded });
            return;
        }
        default:
            throw new Error(`Unknown command: ${command}. Run \"npm run cli -- help\" to list commands.`);
    }
}
function parseFlags(args) {
    const flags = {};
    for (let i = 0; i < args.length; i++) {
        const raw = args[i];
        if (!raw.startsWith("--")) {
            continue;
        }
        const withoutPrefix = raw.slice(2);
        const equalsIndex = withoutPrefix.indexOf("=");
        if (equalsIndex >= 0) {
            const key = withoutPrefix.slice(0, equalsIndex);
            const value = withoutPrefix.slice(equalsIndex + 1);
            flags[key] = value;
            continue;
        }
        const key = withoutPrefix;
        const next = args[i + 1];
        if (next && !next.startsWith("--")) {
            flags[key] = next;
            i++;
        }
        else {
            flags[key] = "true";
        }
    }
    return flags;
}
function requiredFlag(flags, key) {
    const value = flags[key];
    if (!value || value.trim().length === 0) {
        throw new Error(`Missing required flag: --${key}`);
    }
    return value;
}
function optionalFlag(flags, key) {
    const value = flags[key];
    return value && value.trim().length > 0 ? value : undefined;
}
function requiredCsvFlag(flags, key) {
    const value = requiredFlag(flags, key);
    const items = value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    if (items.length === 0) {
        throw new Error(`Flag --${key} must include at least one comma-separated value.`);
    }
    return items;
}
function parseStepsInput(flags) {
    if (optionalFlag(flags, "artifact-file")) {
        throw new Error("Do not combine --artifact-file with --steps-file or --steps-json.");
    }
    const stepsFile = optionalFlag(flags, "steps-file");
    const stepsJson = optionalFlag(flags, "steps-json");
    if (!stepsFile && !stepsJson) {
        throw new Error("Missing required flag: --steps-file <path> or --steps-json <json>");
    }
    if (stepsFile && stepsJson) {
        throw new Error("Use only one of --steps-file or --steps-json, not both.");
    }
    const raw = stepsFile
        ? require("fs").readFileSync(path.resolve(stepsFile), "utf8")
        : stepsJson;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        throw new Error(`Invalid steps JSON: ${errorMsg}`);
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Steps must be a non-empty JSON array.");
    }
    for (const [index, step] of parsed.entries()) {
        if (!step || typeof step !== "object" || typeof step.action !== "string" || step.action.trim().length === 0) {
            throw new Error(`Step at index ${index} must be an object with a non-empty 'action' string.`);
        }
    }
    return parsed;
}
function parseArtifactFile(filePath) {
    if (!filePath) {
        return undefined;
    }
    const raw = require("fs").readFileSync(path.resolve(filePath), "utf8");
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        throw new Error(`Invalid artifact JSON: ${errorMsg}`);
    }
    if (!parsed || typeof parsed !== "object") {
        throw new Error("Artifact must be a JSON object.");
    }
    if (parsed.operation !== "create_xray_test") {
        throw new Error(`Artifact operation must be 'create_xray_test', got '${parsed.operation ?? "undefined"}'.`);
    }
    if (typeof parsed.summary !== "string" || parsed.summary.trim().length === 0) {
        throw new Error("Artifact must contain a non-empty 'summary'.");
    }
    if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
        throw new Error("Artifact must contain a non-empty 'steps' array.");
    }
    for (const [index, step] of parsed.steps.entries()) {
        if (!step || typeof step !== "object" || typeof step.action !== "string" || step.action.trim().length === 0) {
            throw new Error(`Artifact step at index ${index} must be an object with a non-empty 'action' string.`);
        }
    }
    return {
        summary: parsed.summary,
        description: typeof parsed.description === "string" ? parsed.description : undefined,
        projectKey: typeof parsed.projectKey === "string" ? parsed.projectKey : undefined,
        steps: parsed.steps,
    };
}
function printJson(payload) {
    console.log(JSON.stringify(payload, null, 2));
}
function printHelp() {
    console.log(`
Jira + Xray CLI

Usage:
  npm run cli -- <command> [flags]

Commands:
  create-issue
    --type <issueTypeName>
    --summary <text>
    [--description <text>]
    [--project <projectKey>]

  create-test
    --summary <text>
    [--description <text>]
    [--project <projectKey>]

    create-test-with-steps
        --summary <text>
        [--description <text>]
        [--project <projectKey>]
        (--steps-file <path-to-json-array> | --steps-json <json-array> | --artifact-file <path-to-xray-test-json>)

  create-test-execution
    --summary <text>
    [--description <text>]
    [--project <projectKey>]

  link-issue
    --test-exec-key <key>
    --issue-key <key>
    [--link-type <name>]

  add-tests
    --test-exec-id <issueKeyOrNumericIssueId>
    --test-ids <idOrKey1,idOrKey2,idOrKey3>

  get-test-run
    --test-exec-id <issueKeyOrNumericIssueId>
    --test-id <issueKeyOrNumericIssueId>

  get-issue-details
    --issue <issueKeyOrNumericIssueId>

  get-issue-summary
    --issue <issueKeyOrNumericIssueId>

    get-test-steps
        --issue <issueKeyOrNumericIssueId>

  test-connection

  upload-evidence
    --test-run-id <xrayRunId>
    --files <path1,path2,path3>

Examples:
  npm run cli -- create-test --summary "Login works"
    npm run cli -- create-test-with-steps --summary "Login works" --steps-file steps.json
    npm run cli -- create-test-with-steps --artifact-file .agent-tmp/xray-test-login.json
  npm run cli -- create-test-execution --summary "Mobile smoke"
  npm run cli -- add-tests --test-exec-id MBA-29 --test-ids MBA-30,MBA-31
  npm run cli -- get-test-run --test-exec-id MBA-29 --test-id MBA-30
  npm run cli -- get-issue-details --issue MBA-29
  npm run cli -- get-issue-summary --issue MBA-29
    npm run cli -- get-test-steps --issue MBA-30
  npm run cli -- test-connection
  npm run cli -- upload-evidence --test-run-id 69d96237994fc2312ee8e629 --files evidence/screenshot.png,evidence/report.JSON
`);
}
main().catch((error) => {
    console.error("CLI error:", error?.response?.data ?? error.message);
    process.exit(1);
});
