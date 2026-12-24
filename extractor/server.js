"use strict";

const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 10000);
const SECRET = process.env.EXTRACTOR_SECRET || "";
const MAX_BYTES = 45 * 1024 * 1024;
const ALLOWED = new Set([
  "youtube.com", "youtu.be", "instagram.com", "tiktok.com"
]);

function allowedHost(host) {
  const value = host.toLowerCase().replace(/^www\./, "");
  return [...ALLOWED].some((domain) => value === domain || value.endsWith("." + domain));
}

function equalSecret(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(raw || "{}")); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

function runYtDlp(url, outputDir) {
  return new Promise((resolve, reject) => {
    const args = [
      "--no-playlist",
      "--no-warnings",
      "--no-progress",
      "--no-part",
      "--restrict-filenames",
      "--age-limit", "17",
      "--max-filesize", "45M",
      "--socket-timeout", "20",
      "--retries", "1",
      "--fragment-retries", "1",
      "-f", "best[ext=mp4][filesize<=45M]/best[height<=720][ext=mp4]/best[filesize<=45M]",
      "-o", path.join(outputDir, "%(id)s.%(ext)s"),
      "--print", "after_move:filepath",
      url
    ];

    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 240_000);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-5000); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.includes("No video formats") ? "No supported public video was found." : "The source could not provide this media. It may be private, unavailable, or unsupported."));
        return;
      }
      const filePath = stdout.trim().split("\n").filter(Boolean).at(-1);
      if (!filePath || !filePath.startsWith(outputDir + path.sep)) {
        reject(new Error("Extractor did not produce a valid media file."));
        return;
      }
      resolve(filePath);
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/health" && req.method === "GET") {
    return send(res, 200, { ok: true, service: "rubika-media-extractor" });
  }

  if (req.url !== "/extract" || req.method !== "POST") {
    return send(res, 404, { ok: false, error: "Not found" });
  }

  if (!SECRET || !equalSecret(req.headers.authorization, "Bearer " + SECRET)) {
    return send(res, 401, { ok: false, error: "Unauthorized" });
  }

  let body;
  try { body = await readJson(req); }
  catch { return send(res, 400, { ok: false, error: "Invalid request" }); }

  let url;
  try {
    url = new URL(String(body.url || ""));
  } catch {
    return send(res, 400, { ok: false, error: "Invalid URL" });
  }

  if (url.protocol !== "https:" || url.username || url.password || !allowedHost(url.hostname)) {
    return send(res, 400, { ok: false, error: "This source is not supported." });
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rubika-media-"));
  try {
    const filePath = await runYtDlp(url.toString(), dir);
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_BYTES) {
      throw new Error("The media exceeds the supported size limit.");
    }

    const fileName = path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "video.mp4";
    const ext = path.extname(fileName).toLowerCase();
    const mime = ext === ".mp4" ? "video/mp4" : ext === ".webm" ? "video/webm" : ext === ".m4a" ? "audio/mp4" : "application/octet-stream";
    const data = await fs.readFile(filePath);

    res.writeHead(200, {
      "content-type": mime,
      "content-length": String(data.length),
      "content-disposition": 'attachment; filename="' + fileName + '"',
      "x-media-filename": fileName,
      "cache-control": "no-store"
    });
    res.end(data);
  } catch (error) {
    send(res, 422, { ok: false, error: error.message || "Extraction failed" });
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("media extractor listening on " + PORT);
});
