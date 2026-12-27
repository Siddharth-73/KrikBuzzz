# Match centre architecture

```mermaid
flowchart TD
  UI[React client] -->|REST| API[Express]
  Hub[WebSocket hub] -->|Ordered events| UI
  Sim[2.5 second timer] --> DB[(SQLite WAL)]
  API --> DB
  DB -->|Replay| Hub
  Sim -->|After commit| Hub
  Sim -->|Async commentary| AI[LLM adapter]
  API -->|Moderation and tool choice| AI
  AI -->|Commentary updates| Hub
```

## Contract mapped to the supplied full brief

The only match is demo. All writes under matches require Authorization using Bearer plus the login token. Bodies and responses are JSON. Times are Unix milliseconds. Errors carry an error string.

| Method and path | Contract |
|---|---|
| GET /api/health | {"status":"ok"} |
| POST /api/auth/signup | {email,password,name} → {token,user} |
| POST /api/auth/login | {email,password} → {token,user} |
| GET /api/matches | {matches} with current score, seq, next and AI configuration flag |
| GET /api/matches/:id/balls?since=0 | {balls} with every event strictly after the cursor |
| WS /ws?matchId=demo&since=0 | Each delivery has type ball and increasing integer seq. Other event types are sync, chat, commentary and leaderboard |
| POST /api/matches/:id/predictions | {innings,over,bucket} with optional game guard. Buckets are 0-5, 6-10 and 11+ |
| GET /api/matches/:id/leaderboard | {leaderboard} ordered by points then user id |
| POST /api/matches/:id/chat | {text}. Returns 422 for abuse, 429 for throttling |
| GET /api/matches/:id/chat | Extra read endpoint for the latest 50 messages |
| POST /api/matches/:id/ask | {question} → {answer} |
| POST /api/matches/:id/simulate | Admin advances one extra delivery. Fans receive 403 |

## Storage and scoring

schema.sql defines users, balls, predictions and messages. There is no separate match table because demo is constant. Each ball stores the complete post-delivery state as JSON. Restart reads the last committed row. This trades extra disk usage for simple recovery. Game increments after each completed chase and sequence never resets. Overs and innings are one-based in prediction requests. A wide or no-ball adds one run without consuming a legal delivery. This simplified simulator models caught wickets only. It does not model every cricket law.

The first delivery locks an over even if illegal. Predictions are for the next unopened over. SQLite enforces one row per user, game, innings and over. An over ends after six legal deliveries or at innings end. Settlement and the ball insert share one transaction. Exact earns 10, adjacent 3, otherwise 0. Leaderboards reset per game. A prediction for an over that never happens remains unsettled and earns nothing.

## Walkthrough

**Reconnection.** The server excludes replaying sockets from live broadcasts. It reads ordered batches after the cursor and checks again for new rows before switching to live in the same event-loop turn. The browser ignores duplicates and reconnects on gaps. New tabs start with recent history. A since=0 request can be large after weeks of play. Replays cover deliveries, not a full event history of ephemeral notifications.

**Grounding.** The model can request only score, top_scorer, run_rate, wickets, overs, target, required_runs, required_run_rate or refuse. There is no model-generated SQL. The server renders numbers from the current persisted innings snapshot. Unsupported prompts should receive a refusal. Ambiguous questions can still be misclassified. Commentary receives only the delivery and is updated separately after commit. A fallback is shown immediately. Only a sentence naming the batter and using an approved phrase for that exact outcome replaces the fallback. This limits variety. Six concurrent commentary calls leave two slots for interactive requests. Chat goes through a local filter and, with a key, a model classifier. Five attempts are permitted in a rolling ten seconds per fan, including blocked attempts.

**100,000 fans.** A single Node instance will run into socket, outbound bandwidth and event-loop limits. SQLite writes, JSON history and process-local rate limits cannot support multiple independent writers. Split stateless socket gateways from one simulation owner, use a durable sequenced store and shared rate limiter, publish committed events through Redis, recover gaps from storage and disconnect slow consumers. Use centralized model queues with quota monitoring. Benchmark the hosted path before claiming a latency guarantee.

**Interface.** The desktop view places commentary next to the interaction panel. On phones the scoreboard and controls come first. Native buttons, labels, dialog focus, visible focus rings, connection status and textual ball outcomes support keyboard and screen-reader use.

## Trust and persistence

Signup normalizes email and assigns fan server-side. Passwords use bcrypt. A seven-day signed bearer token identifies a user. Each protected request loads their current role from SQLite. Only an environment-provisioned admin can advance the match. The browser clears its session on logout.

Each user can have many messages and predictions through foreign keys to users.id. Balls use seq as the primary key. The single demo match makes match ID implicit. The timer and admin route share one synchronous delivery transaction. Only committed deliveries enter the WebSocket hub. Commentary updates the corresponding row by sequence later. The same process serves the built UI, minimizing deployment dependencies. Run one replica with a persistent disk.

## Cloudflare runtime

Pages Functions forward /api/* and /ws to the private BACKEND service. A single MatchRoom named demo owns Express request handling, a SQLite database and the WebSocket set. AsyncLocalStorage scopes the Node HTTP bridge to that object's Express app. Local Node and production share match.js. The local ws server and Cloudflare WebSocketPair implement the same wire format.

A persistent alarm schedules the next tick before generating a delivery. The scheduled Worker checks every five minutes for a missing or stalled alarm. No viewer is required. A transaction inserts a compressed snapshot and settles predictions. Replay reads compressed rows in batches, sends ordinary JSON and switches to live fan-out without yielding after the last read. An object restart recovers the latest ball. Connections reconnect using their own cursor. In-memory request counters and the commentary cache reset on restart.
