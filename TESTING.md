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

## Hosted verification still required

Check HTTPS health and signup in a private browser window. Connect 50 WSS clients using the current sequence, synchronize clocks, compare every sequence and latency, disconnect one client for several balls and compare replay with REST before checking live continuity. Verify persistence after a service restart. Exercise a real model with safe and abusive chat, unsupported questions and delivery commentary. Test keyboard navigation and screen readers manually. Local measurements do not establish public latency or uptime.
