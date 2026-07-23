"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.xrayGql = xrayGql;
const axios_1 = __importDefault(require("axios"));
const config_1 = require("../config");
const xray_1 = require("../auth/xray");
/**
 * Thin client for Xray GraphQL operations.
 *
 * This project uses GraphQL for Xray interactions because the connected Xray
 * Cloud instance exposes GraphQL while the REST endpoints used originally were
 * not available.
 */
/**
 * Executes a GraphQL query or mutation against the Xray Cloud GraphQL API.
 * Automatically handles token refresh on 401.
 *
 * @param query The GraphQL query or mutation string.
 * @param variables Optional variables referenced by the operation.
 * @returns The `data` field of the GraphQL response with type `T`.
 */
async function xrayGql(query, variables) {
    const token = await (0, xray_1.getXrayToken)();
    try {
        return await sendGql(token, query, variables);
    }
    catch (error) {
        const axiosError = error;
        if (axiosError.response?.status === 401) {
            (0, xray_1.invalidateXrayToken)();
            const freshToken = await (0, xray_1.getXrayToken)();
            return sendGql(freshToken, query, variables);
        }
        throw error;
    }
}
/**
 * Sends a GraphQL request with a concrete token and normalizes GraphQL errors
 * into a single JavaScript exception.
 */
async function sendGql(token, query, variables) {
    const response = await axios_1.default.post(`${config_1.config.xray.baseUrl}/api/v2/graphql`, { query, variables }, {
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
        },
    });
    const { data, errors } = response.data;
    if (errors && errors.length > 0) {
        throw new Error(`Xray GraphQL error: ${errors.map((e) => e.message).join("; ")}`);
    }
    if (!data) {
        throw new Error("Xray GraphQL: empty response data");
    }
    return data;
}
