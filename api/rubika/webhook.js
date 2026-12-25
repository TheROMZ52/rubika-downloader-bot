"use strict";

const crypto = require("node:crypto");
const { sendText, sendUploadedFile } = require("../../lib/rubika");
const { fetchMedia, platformName } = require("../../lib/media");

const EXTRACTABLE_PLATFORMS = new Set(["اینستاگرام", "یوتیوب", "تیک‌تاک"]);
const GITHUB_REPO = "TheROMZ52/rubika-downloader-bot";
const GITHUB_WORKFLOW = "extract-and-send.yml";

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function extractUrl(text) {
  const match = String(text || "").match(/https?:\/\/[^\s<>]+/i);
  return match ? match[0].replace(/[)\]}>,.!؟?؛،]+$/u, "") : null;
}

async function dispatchExtraction(url, chatId, replyTo) {
  const token = process.env.GH_ACTIONS_TOKEN;
  const keyHex = process.env.GH_ACTIONS_PAYLOAD_KEY || "";
  if (!token || !/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("اجرای موتور دانلود موقتاً تنظیم نشده است.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  const plain = Buffer.from(JSON.stringify({ url, chat_id: chatId, reply_to: replyTo || "" }));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const payload = [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");

  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`, {
    method: "POST",
    headers: {
      "accept": "application/vnd.github+json",
      "authorization": `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      "user-agent": "RubikaDownloaderBot"
    },
    body: JSON.stringify({
      ref: "feat/social-media-extraction",
      inputs: { payload }
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (response.status !== 204) {
    console.error("[rubika-webhook] GitHub Actions dispatch failed:", response.status);
    throw new Error("ارسال درخواست به موتور دانلود ناموفق بود.");
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const secret = process.env.WEBHOOK_SECRET;
  const querySecret = typeof req.query?.secret === "string" ? req.query.secret : "";
  if (!secret || !safeEqual(querySecret, secret)) {
    return res.status(401).json({ ok: false });
  }

  const token = process.env.RUBIKA_BOT_TOKEN;
  if (!token) return res.status(503).json({ ok: false, error: "Bot is not configured" });

  const body = req.body && typeof req.body === "object"
    ? req.body
    : (() => { try { return JSON.parse(req.body || "{}"); } catch { return {}; } })();

  const update = body.update;
  if (!update || update.type !== "NewMessage" || !update.new_message) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const message = update.new_message;
  if (message.sender_type === "Bot" || !update.chat_id) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const chatId = update.chat_id;
  const text = String(message.text || "").trim();
  const replyTo = message.message_id;

  try {
    if (/^\/(start|help)(?:\s|$)/i.test(text)) {
      await sendText(
        token,
        chatId,
        "سلام! لینک یک ویدئوی عمومی از اینستاگرام، یوتیوب یا تیک‌تاک، یا لینک مستقیم فایل رو بفرست.\n\n" +
        "فقط محتوای عمومی و قابل‌دسترسی پشتیبانی می‌شه؛ لینک خصوصی، نیازمند ورود یا محدودشده قابل دریافت نیست.\n" +
        "محدودیت فایل: حداکثر ۴۵ مگابایت برای ویدئو و ۱۰ مگابایت برای عکس.",
        replyTo
      );
      return res.status(200).json({ ok: true });
    }

    const url = extractUrl(text);
    if (!url) {
      await sendText(token, chatId, "لینک ویدئو یا فایل رو بفرست. برای راهنما /help رو ارسال کن.", replyTo);
      return res.status(200).json({ ok: true });
    }

    const parsed = new URL(url);
    const platform = platformName(parsed.hostname);
    let media;

    if (platform) {
      if (!EXTRACTABLE_PLATFORMS.has(platform)) {
        await sendText(token, chatId, `در حال حاضر استخراج از ${platform} پشتیبانی نمی‌شه.`, replyTo);
        return res.status(200).json({ ok: true });
      }
      await sendText(token, chatId, `لینک ${platform} دریافت شد؛ درخواست دانلود ثبت شد. بعد از آماده‌شدن، فایل همین‌جا ارسال می‌شه.`, replyTo);
      await dispatchExtraction(url, chatId, replyTo);
      return res.status(200).json({ ok: true, queued: true });
    } else {
      await sendText(token, chatId, "لینک مستقیم فایل دریافت شد؛ دارم بررسی و آماده‌اش می‌کنم…", replyTo);
      media = await fetchMedia(url);
    }

    const sizeMb = (media.size / (1024 * 1024)).toFixed(2);
    await sendUploadedFile(
      token,
      chatId,
      media.buffer,
      media.fileName,
      media.mimeType,
      `آماده شد • ${sizeMb} مگابایت`
    );
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "خطای ناشناخته";
    const safeText = messageText.length > 220 ? messageText.slice(0, 220) : messageText;
    try {
      await sendText(token, chatId, `دانلود انجام نشد: ${safeText}`);
    } catch (sendError) {
      const sendMessage = sendError instanceof Error ? sendError.message : "Unknown Rubika send error";
      console.error("[rubika-webhook] Could not send failure notice:", sendMessage.slice(0, 220));
    }
  }

  return res.status(200).json({ ok: true });
};
