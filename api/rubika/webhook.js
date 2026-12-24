"use strict";

const crypto = require("node:crypto");
const { sendText, sendUploadedFile } = require("../../lib/rubika");
const { fetchMedia, platformName } = require("../../lib/media");

const EXTRACTABLE_PLATFORMS = new Set(["اینستاگرام", "یوتیوب", "تیک‌تاک"]);
const MAX_EXTRACTED_BYTES = 45 * 1024 * 1024;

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

async function fetchExtractedMedia(url) {
  const base = process.env.EXTRACTOR_URL;
  const secret = process.env.EXTRACTOR_SECRET;
  if (!base || !secret) throw new Error("موتور استخراج هنوز روی سرور تنظیم نشده است.");

  const endpoint = new URL("/extract", base);
  if (endpoint.protocol !== "https:") throw new Error("آدرس موتور استخراج باید HTTPS باشد.");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${secret}`
    },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(250000)
  });

  if (!response.ok) {
    let detail = "استخراج از این لینک ممکن نشد.";
    try {
      const data = await response.json();
      if (typeof data.error === "string") detail = data.error.slice(0, 180);
    } catch {}
    throw new Error(detail);
  }

  const size = Number(response.headers.get("content-length") || 0);
  if (size > MAX_EXTRACTED_BYTES) throw new Error("حجم فایل از محدودیت بات بیشتر است.");

  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_EXTRACTED_BYTES) {
    throw new Error("حجم یا محتوای فایل قابل‌قبول نیست.");
  }

  const fileName = response.headers.get("x-media-filename") || "media.mp4";
  const mimeType = (response.headers.get("content-type") || "video/mp4").split(";")[0].trim();
  return { buffer, fileName, mimeType, size: buffer.length };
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
      await sendText(token, chatId, `لینک ${platform} دریافت شد؛ دارم ویدئوی عمومی رو آماده می‌کنم…`, replyTo);
      media = await fetchExtractedMedia(url);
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
    } catch {
      console.error("[rubika-webhook] Could not send failure notice");
    }
  }

  return res.status(200).json({ ok: true });
};
