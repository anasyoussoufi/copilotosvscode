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
exports.uploadEvidence = uploadEvidence;
exports.uploadEvidenceBatch = uploadEvidenceBatch;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const graphql_1 = require("../xray/graphql");
/**
 * Evidence upload module.
 *
 * Xray GraphQL accepts evidence as base64-encoded attachments. This module is
 * responsible for reading the file, resolving the MIME type, and normalizing
 * the mutation response for callers.
 */
/**
 * Uploads a file as evidence to a specific test run via Xray GraphQL.
 *
 * The file is base64-encoded and sent as part of the mutation.
 * Supports any file type: images (PNG, JPG), videos (MP4, MOV),
 * reports (JSON), logs (TXT, LOG), and generic files.
 *
 * @param testRunId - The Xray test run ID (obtained via getTestRun)
 * @param filePath  - Absolute or relative path to the file to upload
 * @returns        Metadata of the uploaded attachment
 */
async function uploadEvidence(testRunId, filePath) {
    if (!fs.existsSync(filePath)) {
        throw new Error(`Evidence file not found: ${filePath}`);
    }
    const filename = path.basename(filePath);
    const mimeType = resolveMimeType(filename);
    const data = fs.readFileSync(filePath).toString("base64");
    const result = await (0, graphql_1.xrayGql)(`mutation AddEvidence($id: String!, $evidence: [AttachmentDataInput]!) {
      addEvidenceToTestRun(id: $id, evidence: $evidence) {
        addedEvidence
        warnings
      }
    }`, { id: testRunId, evidence: [{ filename, mimeType, data }] });
    const { addedEvidence, warnings } = result.addEvidenceToTestRun;
    if (warnings && warnings.length > 0) {
        console.warn(`  [Xray warning] ${warnings.join("; ")}`);
    }
    if (!addedEvidence || addedEvidence.length === 0) {
        throw new Error(`Evidence upload returned empty result for run ${testRunId}`);
    }
    // addedEvidence is a list of attachment IDs/names returned by Xray
    return { id: addedEvidence[0], filename, fileSize: fs.statSync(filePath).size };
}
/**
 * Uploads multiple evidence files to a test run sequentially.
 *
 * Sequential uploads keep memory usage predictable and simplify failure
 * handling when one of the files is rejected.
 */
async function uploadEvidenceBatch(testRunId, filePaths) {
    const results = [];
    for (const filePath of filePaths) {
        const result = await uploadEvidence(testRunId, filePath);
        results.push(result);
    }
    return results;
}
/**
 * Maps file extensions to MIME types expected by Xray and browsers.
 * Falls back to `application/octet-stream` for unknown extensions.
 */
function resolveMimeType(filename) {
    const ext = path.extname(filename).toLowerCase();
    const map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".avi": "video/x-msvideo",
        ".json": "application/json",
        ".txt": "text/plain",
        ".log": "text/plain",
        ".xml": "application/xml",
        ".pdf": "application/pdf",
        ".zip": "application/zip",
    };
    return map[ext] ?? "application/octet-stream";
}
