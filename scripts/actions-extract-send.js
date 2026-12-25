"use strict";

const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { sendText, sendUploadedFile } = require("../lib/rubika");

const MAX_BYTES = 45 * 1024 * 1024;
const ALLOWED = new Set(["youtube.com", "youtu.be", "instagram.com", "tiktok.com"]);

function validateUrl(value) {
  const url = new URL(value);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const allowed = [...ALLOWED].some((domain) => host === domain || host.endsWith("." + domain));
  if (url.protocol !== "https:" || url.username || url.password || !allowed) {
    throw new Error("این لینک از منابع عمومی پشتیبانی‌شده نیست.");
  }
  return url.toString();
}

function extract(url, dir) {
  return new Promise((resolve, reject) => {
    const args = [
      "--no-playlist", "--no-warnings", "--no-progress", "--no-part",
      "--restrict-filenames", "--age-limit", "17", "--max-filesize", "45M",
      "--socket-timeout", "20", "--retries", "1", "--fragment-retries", "1",
      "-f", "best[ext=mp4][filesize<=45M]/best[height<=720][ext=mp4]/best[filesize<=45M]",
      "-o", path.join(dir, "%(id)s.%(ext)s"),
      "--print", "after_move:filepath", url
    ];
    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 240000);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.includes("No video formats")
          ? "ویدئوی عمومیِ قابل‌دسترسی پیدا نشد."
          : "استخراج ناموفق بود؛ ممکن است لینک خصوصی، حذف‌شده یا پشتیبانی‌نشده باشد."));
        return;
      }
      const file = stdout.trim().split("\n").filter(Boolean).at(-1);
      if (!file || !file.startsWith(dir + path.sep)) {
        reject(new Error("فایل خروجی معتبر نیست."));
        return;
      }
      resolve(file);
    });
  });
}

async function main() {
  const token = process.env.RUBIKA_BOT_TOKEN;
  const chatId = process.env.CHAT_ID;
  const replyTo = process.env.REPLY_TO || undefined;
  if (!token || !chatId) throw new Error("تنظیمات امن ربات در GitHub Actions کامل نیست.");

  let dir;
  try {
    const url = validateUrl(process.env.MEDIA_URL || "");
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "rubika-actions-"));
    const file = await extract(url, dir);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_BYTES) {
      throw new Error("حجم فایل از سقف ۴۵ مگابایت بیشتر است یا فایل خالی است.");
    }
    const fileName = path.basename(file).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "video.mp4";
    const ext = path.extname(fileName).toLowerCase();
    const mime = ext === ".mp4" ? "video/mp4" : ext === ".webm" ? "video/webm" : ext === ".m4a" ? "audio/mp4" : "application/octet-stream";
    const buffer = await fs.readFile(file);
    await sendUploadedFile(token, chatId, buffer, fileName, mime, "آماده شد • " + (buffer.length / 1048576).toFixed(2) + " مگابایت");
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطای ناشناخته";
    try {
      if (token && chatId) await sendText(token, chatId, "دانلود انجام نشد: " + message.slice(0, 180), replyTo);
    } catch {}
    throw error;
  } finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Extraction failed");
  process.exitCode = 1;
});
