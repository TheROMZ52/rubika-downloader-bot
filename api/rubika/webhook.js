"use strict";

const crypto = require("node:crypto");
const { sendText, sendUploadedFile } = require("../../lib/rubika");
const { fetchMedia, platformName } = require("../../lib/media");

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
        "سلام! لینک مستقیم فایل عمومی رو بفرست تا در روبیکا برات ارسالش کنم.\n\n" +
        "فرمت‌های رایج: عکس، MP4، MP3 و فایل‌های عمومی.\n" +
        "لینک باید HTTPS و مستقیمِ فایل باشه؛ لینک صفحه‌های شبکه‌های اجتماعی در این نسخه دانلود نمی‌شه.\n\n" +
        "محدودیت روبیکا: عکس تا ۱۰ مگابایت و فایل/ویدئو تا ۵۰ مگابایت.",
        replyTo
      );
      return res.status(200).json({ ok: true });
    }

    const url = extractUrl(text);
    if (!url) {
      await sendText(token, chatId, "لینک مستقیم فایل رو بفرست. برای راهنما هم /help رو ارسال کن.", replyTo);
      return res.status(200).json({ ok: true });
    }

    const parsed = new URL(url);
    const platform = platformName(parsed.hostname);
    if (platform) {
      await sendText(
        token,
        chatId,
        `این لینک مربوط به ${platform} هست، اما این نسخه فقط لینک مستقیم فایل رو دریافت می‌کنه و از لینک صفحه‌های ${platform} استخراج انجام نمی‌ده.`,
        replyTo
      );
      return res.status(200).json({ ok: true });
    }

    await sendText(token, chatId, "لینک دریافت شد؛ دارم بررسی و آماده‌اش می‌کنم…", replyTo);
    const media = await fetchMedia(url);
    const sizeMb = (media.size / (1024 * 1024)).toFixed(2);
    await sendUploadedFile(
      token,
      chatId,
      media.buffer,
      media.fileName,
      media.mimeType,
      `دانلود با موفقیت انجام شد • ${sizeMb} مگابایت`
    );
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "خطای ناشناخته";
    const safeText = messageText.length > 220 ? messageText.slice(0, 220) : messageText;
    try {
      await sendText(token, chatId, `دانلود انجام نشد: ${safeText}`);
    } catch {
      console.error("[rubika-webhook] Could not send failure notice");
    }
  }

  return res.status(200).json({ ok: true });
};
