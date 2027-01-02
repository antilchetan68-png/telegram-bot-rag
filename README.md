# Chetan vs Nk — Live Chess ♟️🎙️

A mobile-first, private two-player chess room with authoritative move validation, real-time text chat, and peer-to-peer WebRTC voice. One Node.js process: Express serves the client, Socket.IO carries the live rooms, Next.js route handlers optionally archive finished games to PostgreSQL.

> This repository used to hold a Telegram RAG bot. It has been cleaned out and now contains only this chess app.

## Features

- Full legal move validation with `chess.js` on both client and server; the server is authoritative (seat, colour, turn, room membership, legality).
- Check, checkmate, stalemate, threefold repetition, insufficient material, fifty-move draws, draw by agreement, resignation, and voted rematches. Colours swap every rematch.
- Tap-to-move, drag-to-move, legal target hints, underpromotion, last-move/check highlights, board flip, captured pieces, material score, SAN history, and position review.
- Exactly two named seats — **Chetan** and **Nk**. A six-character room code plus invite URL lets both players join from separate phones.
- Reconnecting Socket.IO transport with device-saved seat tokens; disconnects pause the game and state is restored on return.
- Private room chat with typing state, unread badge, rate limiting, and a 120-message cap.
- Voice over WebRTC using Socket.IO offer/answer/ICE signalling, public STUN, optional TURN, mute, push-to-talk, and explicit connection states. Microphone capture only starts after pressing **Start voice**; nothing is recorded.
- Optional PostgreSQL archive of every completed game and move (the app plays fine without a database).

## Quick start

Requires Node.js 20 or newer. No database, no `.env` — just:

```bash
npm install
npm run dev      # http://localhost:3000
```

To play against yourself on one machine, use two browsers (or a normal and a private window) so the two seat tokens don't overwrite each other.

Production mode:

```bash
npm run build
npm start
```

The server listens on `0.0.0.0:3000`; override with `PORT` / `HOST`.

### Optional Postgres archive

```bash
cp .env.example .env      # set DATABASE_URL
npx drizzle-kit push      # create the tables
```

Without `DATABASE_URL` the lobby simply shows "no completed games yet" — chess, chat, and voice are unaffected, and the health check still returns `{ "ok": true, "database": false }`.

## Playing a game

1. Chetan opens the app, picks **Chetan**, taps **Create private room**.
2. Tap the room code to copy it with the invite URL, or use the phone Share button.
3. Nk opens the invite link (or the home page), picks **Nk**, enters the 6-character code, taps **Join room**.
4. Chetan has White in round one. For voice, **both** players open the Voice tab and press **Start voice**, then allow the microphone.
5. After a result, both tap **Request rematch** — the board resets with colours swapped.

An empty room is kept for 30 minutes so a disconnected player can reconnect with their saved seat token.

## Deploy

This is a **stateful Node web service**, not a static site: Socket.IO rooms live in the process memory, so it cannot run on GitHub Pages, on a static host, or as a serverless function.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/antilchetan68-png/telegram-bot-rag)

1. **Render (free, easiest)** — the button above (or *New → Blueprint* and pick this repo) reads [`render.yaml`](render.yaml). Free plan gives managed HTTPS + WebSockets, which is exactly what voice needs. First load after 15 idle minutes takes ~30s to wake.
2. **Railway / Fly.io / Koyeb / any Node VM** — the included [`Dockerfile`](Dockerfile) builds and runs it: build `npm ci && npm run build`, start `npm start`, health check `/api/health`.
3. **Custom Nginx** — proxy to `127.0.0.1:3000`, forward `Host` and `X-Forwarded-Proto`, and pass `Upgrade` / `Connection` headers for WebSockets. TLS must terminate with a real certificate before proxying.

Keep the deployment at **one instance**. Multiple replicas would split the in-memory rooms; add a shared Socket.IO adapter and sticky sessions first.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Optional Postgres archive for finished games |
| `STUN_URLS` | Comma-separated STUN servers (defaults to Google STUN) |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Optional TURN relay; enabled only when all three are set |
| `CLIENT_ORIGIN` | Comma-separated allowed Socket.IO origins, only for a separately hosted client |
| `MATCH_INTERNAL_SECRET` | Shared secret protecting the internal archive route; generated at boot if unset |
| `PORT`, `HOST` | Listener overrides |

Browsers allow microphone access only on `localhost` or a **secure HTTPS origin** — so voice works on the deployed HTTPS URL, and on `http://192.168.x.x:3000` chess/chat work but voice correctly shows an HTTPS warning. Strict carrier-grade NAT may need TURN (Twilio, Metered, Cloudflare Calls, or self-hosted coturn); prefer short-lived credentials from the provider.

## Project layout

```
server.js                     Express + Next.js + Socket.IO rooms, chess authority, chat, WebRTC signalling
public/index.html             lobby, board, bottom-sheet tabs, chat, voice, history, dialogs
public/style.css              dark responsive UI, safe areas, board states
public/app.js                 board interaction, room lifecycle, chat UI, move review, WebRTC media
src/app/api/health/route.ts   health check (works with or without a database)
src/app/api/matches/route.ts  recent-match API + chess-validated internal archive endpoint
src/db/index.ts               optional Drizzle/Postgres connection
src/db/schema.ts              matches + match_moves tables
scripts/smoke-test.js         end-to-end Socket.IO test: create, join, move, chat, resign, rematch, voice
```

## Verifying a deployment

```bash
npm test                                # two real clients play a full room flow
npm test -- https://your-app.onrender.com
```

Then check by hand: join from two phones, move a few pieces, send a chat message, start voice on both sides, resign, and request a rematch. `/api/health` should return `{"ok":true,...}`.

## Operational notes

- Live rooms are ephemeral and in memory; restarting the process ends them. Completed games are durable only in PostgreSQL.
- Chat history belongs to the live room and is not archived.
- WebRTC audio flows peer-to-peer (or through the configured TURN relay); the server relays signalling only and never records audio.
