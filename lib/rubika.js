"use strict";

const API_BASE = "https://botapi.rubika.ir/v3";

async function rubikaCall(token, method, payload = {}) {
  if (!token) throw new Error("RUBIKA_BOT_TOKEN is not configured");

  const response = await fetch(`${API_BASE}/${encodeURIComponent(token)}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("Rubika returned an invalid response");
  }

  if (!response.ok || (data.status && data.status !== "OK")) {
    const detail = data.status_det || data.message || `HTTP ${response.status}`;
    throw new Error(`Rubika API error: ${String(detail).slice(0, 180)}`);
  }

  return data.data || data;
}

async function sendText(token, chatId, text, replyTo) {
  const payload = { chat_id: chatId, text };
  if (replyTo) payload.reply_to_message_id = replyTo;
  return rubikaCall(token, "sendMessage", payload);
}

async function sendUploadedFile(token, chatId, buffer, fileName, mimeType, caption) {
  const normalized = String(mimeType || "application/octet-stream").toLowerCase().split(";")[0];
  let fileType = "File";

  if (normalized === "image/jpeg" || normalized === "image/png" || normalized === "image/gif" || normalized === "image/webp") {
    fileType = "Image";
  } else if (normalized === "video/mp4") {
    fileType = "Video";
  } else if (normalized === "audio/mpeg" && /\.mp3$/i.test(fileName)) {
    fileType = "Music";
  }

  const requested = await rubikaCall(token, "requestSendFile", { type: fileType });
  const uploadUrl = requested.upload_url || requested.data?.upload_url;
  if (!uploadUrl) throw new Error("Rubika did not return an upload URL");

  const destination = new URL(uploadUrl);
  if (destination.protocol !== "https:") throw new Error("Rubika returned an insecure upload URL");

  const form = new FormData();
  form.append("file", new Blob([buffer], { type: normalized }), fileName);

  const uploadResponse = await fetch(destination, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(120000)
  });

  const uploadText = await uploadResponse.text();
  let uploadData;
  try {
    uploadData = uploadText ? JSON.parse(uploadText) : {};
  } catch {
    throw new Error("Rubika file upload returned an invalid response");
  }

  if (!uploadResponse.ok || (uploadData.status && uploadData.status !== "OK")) {
    const responsePreview = uploadText
      .replace(/https?:\\/\\/[^\\s"'<>]+/gi, "[url]")
      .replace(/[A-Za-z0-9_-]{40,}/g, "[redacted]")
      .replace(/\\s+/g, " ")
      .slice(0, 240);
    const detail = {
      httpStatus: uploadResponse.status,
      apiStatus: uploadData.status || null,
      statusDetail: uploadData.status_det || null,
      message: uploadData.message || null,
      error: uploadData.error || null,
      responseContentType: uploadResponse.headers.get("content-type"),
      responseBytes: Buffer.byteLength(uploadText),
      responseKeys: Object.keys(uploadData).slice(0, 12),
      responsePreview,
      fileBytes: buffer.length,
      fileMime: normalized,
      fileType
    };
    console.error("[rubika-upload] rejected", JSON.stringify(detail));
    throw new Error("روبیکا فایل را نپذیرفت؛ کد HTTP: " + uploadResponse.status + "، وضعیت: " + String(uploadData.status || "نامشخص") + "، جزئیات: " + String(uploadData.status_det || uploadData.message || uploadData.error || "نامشخص").slice(0, 100));
  }

  const fileId = uploadData.file_id || uploadData.data?.file_id;
  if (!fileId) throw new Error("Rubika did not return a file ID");

  return rubikaCall(token, "sendFile", {
    chat_id: chatId,
    file_id: fileId,
    type: fileType,
    text: caption || ""
  });
}

module.exports = { rubikaCall, sendText, sendUploadedFile };
