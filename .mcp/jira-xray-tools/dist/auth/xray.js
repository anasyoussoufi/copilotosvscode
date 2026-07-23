"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getXrayToken = getXrayToken;
exports.invalidateXrayToken = invalidateXrayToken;
const axios_1 = __importDefault(require("axios"));
const config_1 = require("../config");
let cache = null;
/**
 * Xray Cloud authentication helpers.
 *
 * Xray Cloud requires a bearer token obtained from the client ID and client
 * secret. This module caches that token in memory to avoid authenticating on
 * every request.
 */
/**
 * Returns a valid Xray Cloud bearer token.
 * Authenticates automatically on first call and re-authenticates when the
 * cached token is expired or has been invalidated by the caller.
 *
 * @returns The bearer token string without the `Bearer ` prefix.
 */
async function getXrayToken() {
    (0, config_1.assertConfigInitialized)();
    const now = Date.now();
    // Tokens are valid for 24h; refresh 5 minutes before expiry
    if (cache && now < cache.expiresAt - 5 * 60 * 1000) {
        return cache.token;
    }
    return authenticate();
}
/**
 * Authenticates against Xray Cloud and refreshes the local token cache.
 */
async function authenticate() {
    const response = await axios_1.default.post(`${config_1.config.xray.baseUrl}/api/v2/authenticate`, {
        client_id: config_1.config.xray.clientId,
        client_secret: config_1.config.xray.clientSecret,
    }, { headers: { "Content-Type": "application/json" } });
    const token = response.data;
    cache = {
        token,
        // Xray tokens expire after 24 hours
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
    return token;
}
/**
 * Invalidates the cached token to force re-authentication on next call.
 * Call this when a request returns HTTP 401.
 */
function invalidateXrayToken() {
    cache = null;
}
