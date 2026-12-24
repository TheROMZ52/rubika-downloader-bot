"use strict";

const dns = require("node:dns").promises;
const net = require("node:net");

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 4;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_OTHER_BYTES = 45 * 1024 * 1024;

function isPrivateIPv4(address) {
  const p = address.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPublicAddress(address) {
  const version = net.isIP(address);
  if (version === 4) return !isPrivateIPv4(address);
  if (version === 6) {
    const value = address.toLowerCase();
    if (!/^[23][0-9a-f]{0,3}:/.test(value)) return false;
    if (value.startsWith("2001:db8:")) return false;
    return true;
  }
  return false;
}

async function assertPublicHttpsUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("لینک معتبر نیست.");
  }

  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("فقط لینک مستقیم HTTPS قابل پردازش است.");
  }
  if (url.port && url.port !== "443") {
    throw new Error("پورت این لینک پشتیبانی نمی‌شود.");
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error("مقصد این لینک مجاز نیست.");
  }

  const literalVersion = net.isIP(hostname);
  let addresses;
  if (literalVersion) {
    addresses = [{ address: hostname }];
  } else {
    try {
      addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new Error("دامنه‌ی لینک قابل دسترسی نیست.");
    }
  }

  if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error("آدرس مقصد عمومی و قابل‌دسترسی نیست.");
  }

  return url;
}

function platformName(hostname) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  const platforms = [
    [["instagram.com"], "اینستاگرام"],
    [["youtube.com", "youtu.be"], "یوتیوب"],
    [["tiktok.com"], "تیک‌تاک"],
    [["facebook.com", "fb.watch"], "فیسبوک"],
    [["x.com", "twitter.com"], "ایکس"],
    [["pinterest.com", "pin.it"], "پینترست"]
  ];

  for (const [domains, label] of platforms) {
    if (domains.some((domain) => host === domain || host.endsWith("." + domain))) return label;
  }
  return null;
}

function cleanFileName(value) {
  const cleaned = String(value || "download.bin")
    .replace(/^UTF-8''/i, "")
    .replace(/["']/g, "")
    .split(/[\\/]/).pop()
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim()
    .slice(0, 100);
  return cleaned || "download.bin";
}

function filenameFromResponse(response, url) {
  const disposition = response.headers.get("content-disposition") || "";
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const basic = disposition.match(/filename="?([^";]+)"?/i);
  let name = utf8?.[1] || basic?.[1];

  if (name) {
    try { name = decodeURIComponent(name); } catch {}
  } else {
    name = url.pathname.split("/").pop();
    try { name = decodeURIComponent(name || "download.bin"); } catch {}
  }
  return cleanFileName(name);
}

function extensionForMime(mime) {
  const map = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "video/mp4": ".mp4",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "application/pdf": ".pdf"
  };
  return map[mime] || "";
}

async function readLimitedBody(response, limit) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > limit) throw new Error("حجم فایل از محدودیت بات بیشتر است.");

  if (!response.body) throw new Error("فایل خالی است.");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("حجم فایل از محدودیت بات بیشتر است.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  if (!size) throw new Error("فایل خالی است.");
  return Buffer.concat(chunks, size);
}

async function fetchMedia(input) {
  let current = input;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const url = await assertPublicHttpsUrl(current);
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": "RubikaDownloaderBot/1.0" },
      signal: AbortSignal.timeout(240000)
    });

    if (REDIRECT_STATUSES.has(response.status)) {
      if (hop === MAX_REDIRECTS) throw new Error("تعداد تغییر مسیرهای لینک بیش از حد است.");
      const location = response.headers.get("location");
      if (!location) throw new Error("مسیر جایگزین فایل مشخص نیست.");
      current = new URL(location, url).toString();
      continue;
    }

    if (!response.ok) throw new Error(`سرور فایل پاسخ نامعتبر داد (HTTP ${response.status}).`);

    const mimeType = (response.headers.get("content-type") || "application/octet-stream")
      .split(";")[0].trim().toLowerCase();

    if (mimeType.startsWith("text/") || mimeType.includes("html") || mimeType.includes("javascript")) {
      throw new Error("این لینک به فایل رسانه‌ای مستقیم اشاره نمی‌کند.");
    }

    const isImage = mimeType.startsWith("image/");
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_OTHER_BYTES;
    const buffer = await readLimitedBody(response, maxBytes);
    let fileName = filenameFromResponse(response, url);

    if (!/\.[a-z0-9]{1,8}$/i.test(fileName)) {
      fileName += extensionForMime(mimeType) || ".bin";
    }

    return { buffer, fileName, mimeType, size: buffer.length };
  }

  throw new Error("دریافت فایل انجام نشد.");
}

module.exports = {
  assertPublicHttpsUrl,
  cleanFileName,
  fetchMedia,
  isPublicAddress,
  platformName
};
