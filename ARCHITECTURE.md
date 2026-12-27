# Architecture

## System diagram

```mermaid
flowchart LR
    Browser[React frontend<br/>Vercel] -->|HTTPS JSON API| API[Express API<br/>Render]
    Browser <-->|WebSocket /ws| API
    API -->|authoritative state and history| Mongo[(MongoDB)]
    API -->|dashboard and recent-ball caches<br/>rate limits| Redis[(Redis / Upstash)]
    Scheduler[BallScheduler] -->|persist state and outbox| Mongo
    Outbox[OutboxWorker] -->|publish match events| SNS[AWS SNS]
    SNS --> CommentaryQueue[COMMENTARY_QUEUE_URL]
    SNS --> PredictionQueue[PREDICTION_QUEUE_URL]
    SNS --> CleanupQueue[MATCH_CLEANUP_QUEUE_URL]
    CommentaryQueue --> CommentaryWorker[Commentary SQS consumer]
    PredictionQueue --> PredictionWorker[Prediction settlement consumer]
    CleanupQueue --> CleanupWorker[Match-cycle cleanup consumer]
    CommentaryWorker --> Mongo
    CommentaryWorker --> API
    PredictionWorker --> Mongo
    PredictionWorker --> API
    CleanupWorker --> Mongo
    CleanupWorker --> Redis
```

The API and WebSocket upgrade share the backend HTTP server. The frontend connects to the API using `NEXT_PUBLIC_API_URL` and to the WebSocket server using `NEXT_PUBLIC_WS_URL` (or derives the WebSocket host from the API URL).

## Main data model

MongoDB is the durable source of truth. Redis stores rebuildable/expiring cache and rate-limit data.

| Collection / store | Purpose and relationships |
| --- | --- |
| `users` | User name, normalized unique email, password hash, and `fan` or `admin` role. Password hashes are not returned by the API. |
| `matchstates` | One current state document per match ID, including current innings, score, teams, target, scorecards, match cycle, and latest result. |
| `balls` | Append-only delivery records with match ID, cycle, sequence, delivery outcome, score-after-delivery, and commentary state. `(matchId, seq)` is unique. |
| `outboxevents` | Durable pending/published event records for ball generation, completed overs, and completed match cycles; the outbox worker publishes them to SNS. |
| `predictions` | User and match-cycle scoped over predictions, selected run bucket, settlement outcome, points, and status. An index prevents duplicate predictions for the same user, match, cycle, innings, and over. |
| `chatmessages` | Chat message, match/cycle, user identity, and creation time, indexed for chronological history paging. |
| Redis | Dashboard/recent-ball cache, prediction cache hints, and per-user chat rate-limit state. Cached data can be rebuilt or expire. |

## Event and request flow

1. `BallScheduler` simulates a delivery and persists match state, ball history, and outbox events.
2. `OutboxWorker` publishes `BALL_GENERATED`, `OVER_COMPLETED`, and `MATCH_CYCLE_COMPLETED` events through AWS SNS. SQS consumers handle commentary generation, prediction settlement, and completed-cycle cleanup.
3. The WebSocket hub broadcasts ball events and related commentary/leaderboard/chat updates. On connection, it replays balls after `since`, then switches to live delivery.
4. HTTP handlers validate requests and delegate business rules to application services. JWT bearer middleware protects write operations; simulation additionally requires the `admin` role.
5. Ask the Match loads the current dashboard and uses deterministic matching for a small set of score-related question categories. It does not call an LLM or external AI API.

## Key trade-offs

- **MongoDB plus Redis:** MongoDB owns durable match and user data; Redis accelerates common reads and rate limits. Redis is not treated as the only copy of match history, so cache loss can be recovered from MongoDB.
- **Outbox plus SNS/SQS:** Persisting events before publishing reduces the risk of losing a delivery event between database changes and asynchronous work. It adds worker, queue, retry, and AWS configuration requirements.
- **WebSocket replay plus live stream:** Clients can reconnect with a sequence cursor and recover missed balls before live delivery. Replay buffering and ordered delivery add complexity compared with simple broadcast-only sockets.
- **Deterministic Ask Match:** It requires no AI credentials, external inference service, or AI data transfer and gives reliable answers for supported fields. It intentionally cannot answer open-ended analysis or predict match outcomes.
- **Current demo scope:** The simulator currently initializes the `demo` fixture; the API shapes support match IDs, but there is no external schedule/feed integration or production multi-fixture ingestion.

## Exact integration names

Keep these runtime configuration names unchanged when configuring local or hosted deployments:

`PORT`, `CORS_ORIGINS`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `SNS_TOPIC_ARN`, `BALL_INTERVAL_MS`, `COMMENTARY_QUEUE_URL`, `COMMENTARY_WORKER_CONCURRENCY`, `PREDICTION_QUEUE_URL`, `PREDICTION_WORKER_CONCURRENCY`, `MATCH_CLEANUP_QUEUE_URL`, `SQS_VISIBILITY_TIMEOUT`, `REDIS_URL`, `MATCH_CACHE_TTL_SECONDS`, `RECENT_BALLS_LIMIT`, and `CHAT_BLOCKED_TERMS`.

The frontend environment names are `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL`.

The relevant npm script names are `npm run dev`, `npm run build`, `npm start`, `npm test`, and `npm run seed:admin` (backend); and `npm run dev`, `npm run typecheck`, `npm run lint`, and `npm run build` (frontend).
