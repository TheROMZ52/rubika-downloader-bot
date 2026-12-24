# Rubika Downloader Bot

A Rubika bot that sends public media into the chat.

## Features

- Direct HTTPS file URLs (images, MP4, MP3, PDF and other public files).
- Public video links from Instagram, YouTube and TikTok through an isolated yt-dlp service.
- Rubika Bot API v3 webhook and file upload flow.
- No account cookies, private-post access, DRM circumvention or login-required downloads.
- The extractor applies an age suitability limit and a 45 MB download cap.

Only public, accessible content is supported. A platform may change its website and temporarily break extraction. Rubika post-page extraction is not currently supported; direct public file URLs are supported.

## Architecture

- Vercel runs the Rubika webhook and direct-file downloader.
- Render runs the isolated Docker-based media extractor in `/extractor`.

## Vercel environment

Set these variables in the Vercel project:

- `RUBIKA_BOT_TOKEN`: token for this new Rubika bot.
- `WEBHOOK_SECRET`: a long random secret (at least 32 characters).
- `APP_BASE_URL`: production origin, e.g. `https://your-project.vercel.app`.
- `EXTRACTOR_URL`: public HTTPS origin of the Render extractor service.
- `EXTRACTOR_SECRET`: same secret configured on Render.

## Render environment

Create a Docker web service from this repository:

- Root directory: `extractor`
- Dockerfile: `Dockerfile`
- Health check: `/health`
- Environment: `EXTRACTOR_SECRET` (same value as Vercel)

After both services are deployed, redeploy Vercel and register the Rubika webhook by sending a POST request to `/api/setup` with `Authorization: Bearer YOUR_WEBHOOK_SECRET`.

## Endpoints

- `GET /api/health` — Vercel configuration status.
- `POST /api/setup` — register the Rubika ReceiveUpdate webhook.
- `POST /api/rubika/webhook?secret=...` — receive Rubika updates.
- `GET /health` — extractor health.
- `POST /extract` — authenticated media extraction endpoint.

Never commit tokens or secrets to Git or paste them into source files.

## Limits

- Images: up to 10 MB.
- Other files and extracted media: up to 45 MB (below Rubika's documented 50 MB limit).
- Only HTTPS sources and an explicit platform allowlist are accepted by the extractor.
- The extractor does not use account cookies or attempt to access private or login-required posts.

## Local checks

```bash
npm run check
```

## Official references

- https://rubika.ir/botapi
- https://rubika.ir/botapi/methods
- https://rubika.ir/botapi/models
- https://github.com/yt-dlp/yt-dlp
- https://vercel.com/docs/functions/configuring-functions/duration
