"use strict";

const crypto = require("node:crypto");
const { rubikaCall } = require("../lib/rubika");

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "rubika-downloader-bot-setup";
const REPOSITORY = "TheROMZ52/rubika-downloader-bot";
const REPOSITORY_ID = "1510543891";
const SUBJECT = "repo:TheROMZ52/rubika-downloader-bot:ref:refs/heads/main";
const WORKFLOW_REF = "TheROMZ52/rubika-downloader-bot/.github/workflows/register-rubika-webhook.yml@refs/heads/main";
let jwksCache = { expiresAt: 0, keys: [] };

function decodePart(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

async function getSigningKey(kid) {
  if (Date.now() >= jwksCache.expiresAt || !jwksCache.keys.length) {
    const response = await fetch(`${ISSUER}/.well-known/jwks`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: "application/json" }
    });
    if (!response.ok) throw new Error("Unable to retrieve GitHub signing keys");
    const data = await response.json();
    jwksCache = { keys: data.keys || [], expiresAt: Date.now() + 5 * 60 * 1000 };
  }
  const jwk = jwksCache.keys.find((key) => key.kid === kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) throw new Error("Unknown GitHub signing key");
  return crypto.createPublicKey({ key: jwk, format: "jwk" });
}

async function verifyGitHubToken(token) {
  if (typeof token !== "string" || token.length > 12000) throw new Error("Invalid token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid token");
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Invalid token header");

  const key = await getSigningKey(header.kid);
  const valid = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${parts[0]}.${parts[1]}`),
    key,
    Buffer.from(parts[2], "base64url")
  );
  if (!valid) throw new Error("Invalid token signature");

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (
    claims.iss !== ISSUER ||
    !audiences.includes(AUDIENCE) ||
    claims.sub !== SUBJECT ||
    claims.repository !== REPOSITORY ||
    String(claims.repository_id) !== REPOSITORY_ID ||
    claims.ref !== "refs/heads/main" ||
    claims.workflow_ref !== WORKFLOW_REF ||
    claims.event_name !== "workflow_dispatch" ||
    !Number.isFinite(claims.exp) || claims.exp <= now ||
    !Number.isFinite(claims.iat) || claims.iat > now + 60 ||
    (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now + 60))
  ) {
    throw new Error("GitHub identity claims rejected");
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const authorization = req.headers.authorization || "";
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization);
  if (!match) return res.status(401).json({ ok: false });

  try {
    await verifyGitHubToken(match[1]);
  } catch {
    return res.status(401).json({ ok: false, error: "GitHub Actions identity rejected" });
  }

  const secret = process.env.WEBHOOK_SECRET;
  const baseUrl = process.env.APP_BASE_URL;
  const token = process.env.RUBIKA_BOT_TOKEN;
  if (!secret || !baseUrl || !token) {
    return res.status(503).json({ ok: false, error: "Required production configuration is missing" });
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return res.status(503).json({ ok: false, error: "APP_BASE_URL is invalid" });
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return res.status(503).json({ ok: false, error: "APP_BASE_URL must use HTTPS" });
  }

  const webhookUrl = `${parsed.origin}/api/rubika/webhook?secret=${encodeURIComponent(secret)}`;
  try {
    await rubikaCall(token, "updateBotEndpoints", { url: webhookUrl, type: "ReceiveUpdate" });
    await rubikaCall(token, "setCommands", {
      bot_commands: [
        { command: "start", description: "شروع کار با بات" },
        { command: "help", description: "راهنمای استفاده" }
      ]
    });
    return res.status(200).json({ ok: true, webhook: "registered" });
  } catch {
    console.error("[rubika-setup-oidc] Registration failed");
    return res.status(502).json({ ok: false, error: "Rubika registration failed; check bot configuration" });
  }
};
