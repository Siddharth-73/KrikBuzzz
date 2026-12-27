# KrikBuzzz · India AI Open

**Every Ball. Every Buzz.**

Krikbuzz Live challenge entry for the India AI Open. Follow Delhi vs Mumbai, predict the next over, compete on a live leaderboard, chat with fans and ask questions about the current innings.

[REST and WebSocket contracts](ARCHITECTURE.md) · [Validation](TESTING.md) · [AI usage](AI_USAGE.md)

The demo plays a new delivery every 2.5 seconds. React and Vite serve a mobile-first Midnight Lime match centre. Express, ws and SQLite run in one Node process. No paid cricket feed and no Docker.

## Run locally

Use Node 24 and npm. From this directory run

    npm ci
    cp .env.example .env
    npm run build
    npm start

Open http://localhost:3000 and select Sign in → Create account. Enter a name, email and a password of at least six characters. Signup always makes a fan. Set ADMIN_EMAIL and ADMIN_PASSWORD before first startup for a private test admin. There are no hard-coded login credentials. An existing admin keeps the password from first creation. Use a long random JWT_SECRET to retain sessions across restarts. Production requires this secret.

Use a real AI_KEY for the evaluation. The default is Gemini 3.1 Flash-Lite through [Google’s OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai). Put AI_KEY in the server environment or ignored .env file. Run npm run check:ai to make four real provider requests using synthetic inputs. This consumes quota and fails if any response is missing or unexpected. AI_URL is the complete endpoint and AI_MODEL must support function calling. Keys belong on the server only. In local development without a key, the app uses event descriptions, a small abuse filter and pattern-matched questions. This is offline development mode and does not fulfill the LLM requirement. A failed model call leaves the score running. Moderation fails closed on provider outages when a key is set.

The server initializes the SQLite schema on startup. PORT defaults to 3000 and DB_PATH to match.db. Set NODE_ENV=production on the host. Production chat returns 503 without moderation credentials.

## Follow a match

Read GET /api/matches for the latest sequence. For a fresh local database, try this in the browser console.

```js
const socket = new WebSocket("ws://localhost:3000/ws?matchId=demo&since=0");
socket.onmessage = ({data}) => console.log(JSON.parse(data));
```

Reconnect with the last processed ball sequence. Use GET /api/matches/demo/balls?since=100 for JSON history after delivery 100.

## Tests

    npm test

The Node suite starts an isolated server with a temporary SQLite file, a mock model and throwaway accounts. It checks legal deliveries, innings changes, point boundaries, auth, admin simulation, 50 sockets over two timed balls, simultaneous predictions, leaderboard scoring, chat, moderation, Q&A, ordered replay and restart. No real provider is charged. The latency threshold is 1000 ms per measured delivery.

For UI testing, run a fresh local server without a provider key. In a separate terminal with Python and Playwright installed run

    python -m playwright install chromium
    python browser_test.py

Optional CHROME_PATH selects a Chromium executable. APP_URL defaults to http://localhost:3000. This smoke test creates a fan and posts chat, so use a test database.

## Hosting

Use the included render.yaml with a single always-on Render web service. Review billing before enabling it. The proposed 3 GB persistent disk mounts at /var/data. Keep DB_PATH there. Back up the database and monitor disk space. The free web service can sleep and its local storage is ephemeral. The app serves both the UI and API from the same origin. Use the Render URL to verify health, incognito signup, the demo feed and AI before linking a domain.

For Cloudflare Pages use Node 24, build command npm run build and output dist. Set BACKEND_ORIGIN to the HTTPS Render origin without a path. Deploy the functions directory with Pages, including its root proxy.js dependency. The functions forward /api/* and /ws including upgrades. Attach krikbuzzz.n3ro.in in Pages. Alternatively point the hostname straight to the Render custom domain using Cloudflare DNS. Use the same public host for browser, REST and WebSocket tests. Neither hosted route has been exercised here.

At 2.5 seconds per ball the simulator emits 34,560 deliveries per day. Continuous commentary can require that many model calls plus chat and questions. Check provider quotas and test live tool calls. A free AI tier may be insufficient. A 429 pauses model calls for 30 seconds.

## Submission checklist

Verify the live URL from incognito, run a hosted fan-out test, add actual evaluator login instructions privately where possible, and keep the deployment available through 31 January 2027.

## Feature status and AI usage log

M1–M7 have implementation paths. Live provider quality, production latency and long-running availability are unverified. Redis scale-out, innings highlights, PWA, voice and push bonuses are excluded.

OpenAI Codex assisted with interpreting the supplied brief, designing the simulator, implementing the frontend, backend, database and tests, running local validation and writing docs. The runtime model is called for commentary, question routing and moderation. Review the implementation before any authorship declaration or walkthrough.
