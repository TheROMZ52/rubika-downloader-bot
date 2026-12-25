module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  return res.status(200).json({
    ok: true,
    service: "rubika-downloader-bot",
    configured: Boolean(process.env.RUBIKA_BOT_TOKEN && process.env.WEBHOOK_SECRET),
    socialMediaConfigured: Boolean(
      process.env.GH_ACTIONS_TOKEN &&
      /^[a-f0-9]{64}$/i.test(process.env.GH_ACTIONS_PAYLOAD_KEY || "")
    )
  });
};
