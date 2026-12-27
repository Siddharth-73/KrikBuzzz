# Challenge validation

Run npm ci, npm run build and npm test under Node 24. Expect a successful build and three passing tests. See README for the separate browser test.

| Area | Local evidence |
| --- | --- |
| M1 | Signup role override, duplicate email, login, fan 403, guest 401 and admin delivery |
| M2 | Legal balls, extras, innings, chase, tie, sequence persistence and REST history |
| M3 | 50 WebSocket connections, timed deliveries and ordered reconnect compared with REST |
| M4 | Concurrent submissions, locking, bucket boundaries and leaderboard points |
| M5 | Broadcast, persistence, mock moderation 422 and sliding window 429 |
| M6 | Mock provider, stored commentary update, top scorer and unsupported question |
| M7 | Chrome signup, prediction, chat and question flow plus horizontal overflow checks |

Node 24.24.0 local run passed all three tests and the production build. The test opened 50 sockets from one cursor, checked the next two sequences on each, and measured receipt time minus server creation time on the same machine. All 100 deliveries arrived within the 1,000 ms threshold. Maximum observed latency was 3 ms. Chrome passed at widths 320, 360, 390, 430, 768, 1024 and 1440 pixels for overflow, with interaction checks at 360 pixels.

## Repeatable hosted checks

Check HTTPS health and signup in a private browser window. Connect 50 WSS clients using the current sequence, synchronize clocks, compare every sequence and latency, disconnect one client for several balls and compare replay with REST before checking live continuity. Verify persistence after a service restart. Exercise a real model with safe and abusive chat, unsupported questions and delivery commentary. Test keyboard navigation and screen readers manually. Local measurements do not establish public latency or uptime.

## Hosted verification on 27 December 2026

Run `node verify-live.js https://krikbuzzz.n3ro.in` with a synchronized system clock. Two HTTPS/WSS runs each received six ordered deliveries on every one of 50 clients. Measuring the final three events per client to allow for connection setup, observed delay was 50–452 ms on the first run and 47–304 ms after Worker redeployment. Each reconnect received three missed events and a fourth delivery matching REST. Stored sequences 1–64 spanned the redeployment with 2,497–2,503 ms between consecutive events. These measurements are samples, not an uptime guarantee.

The public host returned the expected health JSON and 401 for anonymous simulation. Admin login, a moderated welcome message, commentary, innings answers and an unrelated question refusal were verified. A fresh Chrome session loaded the scoreboard, live indicator and chat. All seven widths above passed the overflow check. Hosted tests used Workers AI. The simulated provider in npm test still covers the abuse and rate-limit branches. Manual assistive technology checks and a long-running availability test remain outstanding.
