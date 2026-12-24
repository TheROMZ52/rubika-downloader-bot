# Rubika Downloader Bot

A small serverless Rubika bot that accepts **public, direct HTTPS file URLs** and sends the file back into the chat.

## Current scope

- Direct image, MP4, MP3, PDF, and other public file URLs.
- Rubika Bot API v3 webhook.
- Upload flow through `requestSendFile` followed by `sendFile`.
- URL validation, public-IP checks, redirect validation, and size limits.
- No cookies, account login, private posts, DRM bypass, or extraction from social-media page URLs.

This first version intentionally does not claim to download media from Instagram, YouTube, TikTok, or other social-media pages. Those are web pages, not direct file URLs, and need a separate, reliable provider integration.

## Deploy on Vercel

1. Import this repository into a **new Vercel project** named `rubika-downloader-bot`.
2. Add these environment variables to Production:
   - `RUBIKA_BOT_TOKEN`: the fresh token created for this new Rubika bot.
   - `WEBHOOK_SECRET`: a long random secret (at least 32 characters).
   - `APP_BASE_URL`: the production origin, for example `https://your-project.vercel.app`.
3. Redeploy after adding the variables.
4. Register the webhook by making a POST request to `/api/setup` with the header `Authorization: Bearer YOUR_WEBHOOK_SECRET`.
5. Check `GET /api/health`. It should report `configured: true`.

Never commit tokens or secrets to Git and never paste them into source files.

## Endpoints

- `GET /api/health` — health and environment configuration status.
- `POST /api/setup` — registers the Rubika `ReceiveUpdate` webhook. Requires the bearer secret.
- `POST /api/rubika/webhook?secret=...` — receives Rubika updates. The secret is checked before any update is processed.

## Limits

Rubika documents limits of 10 MB for images and 50 MB for generic files and MP4 video. This implementation caps non-image downloads at 45 MB to leave a safety margin. Vercel Hobby Functions can run for up to 300 seconds with Fluid Compute.

## Local checks

```bash
npm run check
```

## Official references

- https://rubika.ir/botapi
- https://rubika.ir/botapi/methods
- https://rubika.ir/botapi/models
- https://vercel.com/docs/functions/configuring-functions/duration
