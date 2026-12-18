# Telegram Ludo Mini App

A full-stack Ludo (Mensch) Telegram Mini App supporting real-time online multiplayer, AI opponents, and local pass-and-play. Built with React, TypeScript, and Cloudflare Workers (Durable Objects, D1, and Static Assets), with an optional Python FastAPI backend for local self-hosting.

## Features

- **Online Multiplayer (2-4 Players):** Private 6-character room codes, direct Telegram invite deep links (`startapp=room_XXXXXX`), real-time WebSocket state sync via Cloudflare Durable Objects (with WebSocket Hibernation and automated bot turn alarms), and quick in-game reactions.
- **Offline Modes:** Play solo against tactical AI bots or pass-and-play with 2-4 players on a single device.
- **Telegram Native UX:** HMAC-SHA256 `initData` authentication, Telegram dark/light theme integration, 3D dice animation, sound effects, haptic feedback, and RTL Persian UI.
- **Profiles & Global Leaderboard:** Persistent ratings, coins, match history, and capture stats backed by Cloudflare D1 (SQLite).
- **Integrated Bot Webhook:** Handles `/start`, `/play`, room invite deep links, and inline queries directly on the edge without a separate bot server.

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Telegram WebApp SDK
- **Edge Backend:** Cloudflare Workers (TypeScript), Durable Objects (SQLite storage), Cloudflare D1
- **Optional Local Backend:** Python, FastAPI, WebSockets, aiogram, SQLite

## Project Structure

```text
.
├── wrangler.jsonc          # Cloudflare Workers, D1, Durable Objects, and Assets config
├── package.json            # Build, migration, typecheck, and deploy scripts
├── migrations/
│   └── 0001_init.sql       # D1 SQL schema (users, matches, match_players)
├── worker/
│   ├── index.ts            # REST API router, WebSocket proxy, and Telegram webhook
│   ├── ludoRoom.ts         # Durable Object managing live multiplayer rooms
│   ├── ludoEngine.ts       # Ludo rules engine and AI decision logic
│   ├── db.ts               # D1 database queries and match recording
│   ├── auth.ts             # Telegram WebApp initData HMAC-SHA256 verification
│   └── telegramBot.ts      # Telegram Bot API webhook and inline query handler
├── frontend/               # React + Vite Mini App client
└── backend/                # Optional local Python FastAPI + aiogram implementation
```

## Local Development

```bash
npm install
npm run build:frontend
npm run db:migrate:local
npm run dev
```

For local testing outside Telegram, copy `.dev.vars.example` to `.dev.vars`, temporarily set `ALLOW_DEV_AUTH` to `"true"` in `wrangler.jsonc`, and open `http://localhost:8787` (use two browser windows or an incognito tab to test multiplayer).

## Configuration

### Public Variables (`wrangler.jsonc`)

| Variable | Description |
| --- | --- |
| `BOT_USERNAME` | Your Telegram bot username without `@` |
| `MINIAPP_SHORT_NAME` | Optional Mini App short name configured in `@BotFather` |
| `ALLOW_DEV_AUTH` | Set to `"false"` in production to enforce Telegram `initData` auth |

### Secrets (`wrangler secret put`)

| Secret | Description |
| --- | --- |
| `BOT_TOKEN` | Bot token from `@BotFather` |
| `WEBHOOK_SECRET` | Random secret string used to verify Telegram webhook requests |

## Deployment (Cloudflare Workers)

1. Create a D1 database and set its ID in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create ludo-miniapp-db
   npm run db:migrate:remote
   ```
2. Set production secrets:
   ```bash
   npx wrangler secret put BOT_TOKEN
   npx wrangler secret put WEBHOOK_SECRET
   ```
3. Build and deploy:
   ```bash
   npm run deploy
   ```
4. Register the Telegram webhook (replace the placeholders with your deployed domain and secret):
   ```bash
   curl -X POST "https://<your-worker-domain>/telegram/setup-webhook" \
     -H "X-Setup-Secret: <YOUR_WEBHOOK_SECRET>"
   ```
5. In `@BotFather`, configure the Menu Button or Mini App URL to point to `https://<your-worker-domain>` and enable inline mode (`/setinline`) for room invites.

## Optional Python Backend

```bash
pip install -r backend/requirements.txt
cp .env.example .env
python backend/run.py
```

Run backend tests:

```bash
pytest backend/tests
```
