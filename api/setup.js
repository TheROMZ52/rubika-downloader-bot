"use strict";

const { rubikaCall } = require("../lib/rubika");
const crypto = require("node:crypto");

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const secret = process.env.WEBHOOK_SECRET;
  const authorization = req.headers.authorization || "";
  if (!secret || !safeEqual(authorization, `Bearer ${secret}`)) {
    return res.status(401).json({ ok: false });
  }

  const baseUrl = process.env.APP_BASE_URL;
  if (!baseUrl || !process.env.RUBIKA_BOT_TOKEN) {
    return res.status(503).json({ ok: false, error: "APP_BASE_URL and RUBIKA_BOT_TOKEN must be configured" });
  }

  let parsed;
  try { parsed = new URL(baseUrl); } catch {
    return res.status(400).json({ ok: false, error: "APP_BASE_URL is invalid" });
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return res.status(400).json({ ok: false, error: "APP_BASE_URL must use HTTPS" });
  }

  const webhookUrl = `${parsed.origin}/api/rubika/webhook?secret=${encodeURIComponent(secret)}`;
  const token = process.env.RUBIKA_BOT_TOKEN;

  try {
    await rubikaCall(token, "updateBotEndpoints", {
      url: webhookUrl,
      type: "ReceiveUpdate"
    });

    await rubikaCall(token, "setCommands", {
      bot_commands: [
        { command: "start", description: "شروع کار با بات" },
        { command: "help", description: "راهنمای استفاده" }
      ]
    });

    return res.status(200).json({ ok: true, webhook: "registered" });
  } catch {
    console.error("[rubika-setup] Registration failed");
    return res.status(502).json({ ok: false, error: "Rubika registration failed; check the bot token and try again" });
  }
};
