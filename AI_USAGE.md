# AI usage

The supplied project credits OpenAI Codex for design, code, tests and documentation. During repository preparation Codex reviewed the challenge contract, edited the server, simulator, client and tests, reproduced contention between commentary and moderation, reserved interactive capacity and reran local checks. Human review of this revision is pending.

At runtime the server sends only delivery facts and allowed phrases for commentary, message text for moderation, or a question for tool selection to the configured chat completions endpoint. Keep credentials server-side. The model cannot run SQL or supply displayed statistics. Classification can still be wrong. Malformed moderation responses and provider failures close production chat temporarily. A missing or rejected commentary response leaves the immediate factual line intact.

Tests use a local mock. Live inference, quota headroom and moderation accuracy require separate evaluation.
