# Rubika Downloader Bot

A Rubika bot that sends public media into the chat.

## Features

- Direct HTTPS file URLs (images, MP4, MP3, PDF and other public files).
- Public video links from Instagram, YouTube and TikTok through a temporary GitHub Actions runner.
- Rubika Bot API v3 webhook and file upload flow.
- No account cookies, private-post access, DRM circumvention or login-required downloads.
- The extraction runner applies an age suitability limit and a 45 MB download cap.

Only public, accessible content is supported. A platform may change its website and temporarily break extraction. Rubika post-page extraction is not currently supported; direct public file URLs are supported.

## Architecture

- Vercel runs the Rubika webhook and direct-file downloader.
- GitHub Actions runs a short-lived yt-dlp job for supported social-media links and sends the resulting file to Rubika.
- The workflow is dispatched through a narrowly scoped GitHub token. The request payload is encrypted between Vercel and Actions.

## Vercel environment

Set these variables in the Vercel project:

- `RUBIKA_BOT_TOKEN`: token for this new Rubika bot.
- `WEBHOOK_SECRET`: a long random secret (at least 32 characters).
- `APP_BASE_URL`: production origin, e.g. `https://your-project.vercel.app`.
- `GH_ACTIONS_TOKEN`: a fine-grained GitHub token with Actions: write permission for this repository.
- `GH_ACTIONS_PAYLOAD_KEY`: a randomly generated 32-byte key encoded as 64 hexadecimal characters; use the same value in Vercel and GitHub Actions secrets.

## GitHub Actions environment

Add these repository Actions secrets:

- `RUBIKA_BOT_TOKEN`: token for this new Rubika bot.
- `GH_ACTIONS_PAYLOAD_KEY`: the same 64-character hexadecimal key configured in Vercel.

The workflow file must exist on the repository default branch. The job checks out the requested feature branch for its runner script.

## Endpoints

- `GET /api/health` — Vercel configuration status.
- `POST /api/setup` — register the Rubika ReceiveUpdate webhook.
- `POST /api/rubika/webhook?secret=...` — receive Rubika updates.
- GitHub Actions workflow `Extract and send media` — temporary social-media extraction and delivery.

Never commit tokens or secrets to Git or paste them into source files.

## Limits

- Images: up to 10 MB.
- Other files and extracted media: up to 45 MB (below Rubika's documented 50 MB limit).
- Only HTTPS sources and an explicit platform allowlist are accepted by the extraction runner.
- The extraction runner does not use account cookies or attempt to access private or login-required posts.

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
