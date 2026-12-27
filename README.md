# Krikbuzz

Krikbuzz is a live demo cricket match app with a React frontend and a TypeScript/Express backend. It streams ball-by-ball updates, shows scorecards and commentary, and supports authenticated predictions, chat, and match questions.

## Project layout

- `frontend/` — React, Vite, TypeScript single-page application.
- `backend/` — Express API, WebSocket server, MongoDB persistence, Redis caches, and AWS SNS/SQS workers.
- `backend/.env.example` — backend environment-variable template. Copy it to `backend/.env` and replace the example values.

## Local setup

Requirements: Node.js with npm, MongoDB, Redis (Upstash is supported), and configured AWS SNS/SQS resources and credentials. The backend requires all of these integrations at startup; setting only MongoDB and Redis is not enough.

### Backend

```sh
cd backend
npm install
cp .env.example .env
# Edit .env with your MongoDB, Redis, and AWS values.
npm run dev
```

The backend listens on `PORT` (default `3000`). Its required configuration includes:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string. |
| `JWT_SECRET` | JWT signing secret, at least 32 characters. |
| `REDIS_URL` | Redis connection URL, for example an Upstash `rediss://` URL. Use its Redis connection URL, not its REST URL or REST token. |
| `AWS_REGION` | AWS region for SNS and SQS. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | AWS credentials with access to the configured resources. |
| `SNS_TOPIC_ARN` | SNS topic used for match events. |
| `COMMENTARY_QUEUE_URL` | SQS queue for commentary work. |
| `PREDICTION_QUEUE_URL` | SQS queue for prediction settlement work. |
| `MATCH_CLEANUP_QUEUE_URL` | SQS queue subscribed to `SNS_TOPIC_ARN` with an `eventType=MATCH_CYCLE_COMPLETED` filter. |
| `CORS_ORIGINS` | Comma-separated exact browser origins allowed to call the API. |

Other supported settings and example values are listed in [`backend/.env.example`](backend/.env.example). Never commit a real `.env`, AWS credential, JWT secret, or Redis URL.

### Frontend

In another terminal:

```sh
cd frontend
npm install
npm run dev
```

The frontend reads `NEXT_PUBLIC_API_URL` for the HTTP API base URL and `NEXT_PUBLIC_WS_URL` for the WebSocket base URL. For local development, set `NEXT_PUBLIC_API_URL=http://localhost:3000`; when omitted, it defaults to `http://localhost:3000`. If `NEXT_PUBLIC_WS_URL` is omitted, the frontend derives the WebSocket URL from the API URL.

For Vercel, set `NEXT_PUBLIC_API_URL` to the deployed backend base URL (for example `https://krikbuzz-00qf.onrender.com`) and optionally `NEXT_PUBLIC_WS_URL` if the WebSocket endpoint should use a different host. Set the exact frontend origin in the backend's `CORS_ORIGINS` on Render, such as `https://krikbuzz-neon.vercel.app`, then redeploy the backend. `CORS_ORIGINS` overrides the backend's built-in local/deployed defaults.

## Build, checks, and tests

```sh
cd backend
npm test
npm run build
```

```sh
cd frontend
npm run typecheck
npm run lint
npm run build
```

## Test logins

There are no shared or hard-coded test credentials.

- **Fan:** sign up through the app or call `POST /api/auth/signup` with your own test email, password, and name, then sign in through the app or `POST /api/auth/login`.
- **Admin:** set `MONGODB_URI`, `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in a private local environment and run `cd backend && npm run seed:admin`. Do not publish or commit the chosen credentials. The seed command requires a password between 8 and 72 UTF-8 bytes.
- The default simulated match ID is `demo`.

## API endpoints

All paths below are relative to the backend origin. Authentication uses `Authorization: Bearer <token>` where noted.

| Method and path | Access | Behavior |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }`. |
| `POST /api/auth/signup` | Public | Accepts `{ "email", "password", "name" }`; returns `token`, `user`, and a `message`. |
| `POST /api/auth/login` | Public | Accepts `{ "email", "password" }`; returns `token`, `user`, and a `message`. |
| `GET /api/matches` | Public | Lists available matches. |
| `GET /api/matches/:id` | Public | Returns match dashboard data and recent balls. |
| `GET /api/matches/:id/dashboard` | Public | Returns match dashboard data. |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ "balls": [...] }` for balls with sequence numbers greater than `since`. Optional `limit` is supported. |
| `GET /ws?matchId=<id>&since=<seq>` | Public WebSocket | Sends ball events with type `"ball"` and increasing integer `seq`; missed balls are replayed before live events. Commentary, chat, and leaderboard events may also be sent. |
| `POST /api/matches/:id/predictions` | Bearer token | Accepts `{ "innings", "over", "bucket" }`; bucket is `0-5`, `6-10`, or `11+`. |
| `GET /api/matches/:id/predictions/me` | Bearer token | Lists the authenticated user's predictions. |
| `GET /api/matches/:id/leaderboard` | Public | Returns the match leaderboard. |
| `GET /api/matches/:id/chat` | Public | Returns chat history. |
| `POST /api/matches/:id/chat` | Bearer token | Accepts `{ "text" }` to post a chat message. |
| `POST /api/matches/:id/ask` | Bearer token | Accepts `{ "question" }`; returns `{ "answer": "..." }`. Answers are generated from current match data using deterministic rules, not an external LLM. |
| `POST /api/matches/:id/simulate` | Admin Bearer token | Simulates one ball; admins only. |

## Feature status

| Feature | Status |
| --- | --- |
| Live match dashboard, scorecard, and ball history | Implemented |
| WebSocket ball replay and live updates | Implemented |
| Commentary generation and delivery | Implemented |
| Signup/login with JWT bearer authentication | Implemented |
| Per-over predictions and leaderboard | Implemented |
| Authenticated fan chat | Implemented |
| Ask the Match | Implemented for current score, teams/players, target, and run rates; unsupported questions receive a fixed fallback |
| Admin-only manual ball simulation | Implemented |
| Multiple live fixtures / external cricket data feed | Not implemented; the current simulator initializes the `demo` match |
| Open-ended generative AI answers | Not implemented |

## AI usage log

- **Runtime AI:** No external AI/LLM service is called. Ask the Match reads the current dashboard and returns deterministic answers for supported question categories.
- **Development assistance:** AI coding assistance was used while implementing and documenting features. No user prompts, credentials, or runtime match data are sent to an AI service by the deployed application.
