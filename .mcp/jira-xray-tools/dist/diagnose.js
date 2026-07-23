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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv = __importStar(require("dotenv"));
const axios_1 = __importDefault(require("axios"));
dotenv.config();
const clientId = process.env.XRAY_CLIENT_ID;
const clientSecret = process.env.XRAY_CLIENT_SECRET;
const baseUrl = "https://xray.cloud.getxray.app";
async function run() {
    // Step 1: Authenticate
    console.log("Authenticating with Xray...");
    const tokenRes = await axios_1.default.post(`${baseUrl}/api/v2/authenticate`, { client_id: clientId, client_secret: clientSecret }, { headers: { "Content-Type": "application/json" } });
    const token = tokenRes.data;
    console.log(`Token obtained (${token.length} chars)\n`);
    const headers = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
    };
    // Decode JWT payload to check region/claims
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    console.log("JWT payload:", JSON.stringify(payload, null, 2), "\n");
    const endpoints = [
        // Basic GET endpoints - should work on any plan
        { method: "GET", path: "/api/v2/testexec/MBA-13" },
        { method: "GET", path: "/api/v2/test/MBA-14" },
        { method: "GET", path: "/api/v2/testrun" },
        // Regional variants
        { method: "GET", path: "/api/v2/testexec/MBA-13", base: "https://us.xray.cloud.getxray.app" },
        { method: "GET", path: "/api/v2/testexec/MBA-13", base: "https://eu.xray.cloud.getxray.app" },
        // GraphQL
        { method: "POST", path: "/api/v2/graphql", body: '{"query":"{getTestExecutions(jql:\\"key=MBA-13\\"){results{issueId}}}"}' },
    ];
    async function gql(query) {
        const res = await axios_1.default.post(`${baseUrl}/api/v2/graphql`, { query }, { headers, validateStatus: () => true });
        return { status: res.status, data: JSON.stringify(res.data).slice(0, 300) };
    }
    // Test 1: Get Tests by JQL
    let r = await gql(`{ getTests(jql: "key = MBA-14", limit: 1) { results { issueId } } }`);
    console.log(`[${r.status}] getTests: ${r.data}\n`);
    // Test 2: Get Test Executions
    r = await gql(`{ getTestExecutions(jql: "key = MBA-13", limit: 1) { results { issueId } } }`);
    console.log(`[${r.status}] getTestExecutions: ${r.data}\n`);
    // Test 3: addTestsToTestExecution mutation  (using numeric IDs from issue creation)
    // MBA-13 id, MBA-14 id — replace with your actual IDs
    r = await gql(`mutation { addTestsToTestExecution(issueId: "MBA-13", testIssueIds: ["MBA-14"]) { addedTests warning } }`);
    console.log(`[${r.status}] addTestsToTestExecution (key): ${r.data}\n`);
    // Test 4: getTestRuns
    r = await gql(`{ getTestRuns(testExecIssueId: "MBA-13", limit: 10) { results { id status { name } } } }`);
    console.log(`[${r.status}] getTestRuns: ${r.data}\n`);
}
run().catch(console.error);
