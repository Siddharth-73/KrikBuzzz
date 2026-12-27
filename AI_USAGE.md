# AI usage

The supplied project credits OpenAI Codex for design, code, tests and documentation. During repository preparation Codex reviewed the challenge contract, edited the server, simulator, client and tests, reproduced contention between commentary and moderation, reserved interactive capacity and reran local checks. Human review of this revision is pending.

At runtime the server sends only delivery facts and allowed phrases for commentary, message text for moderation, or a question for tool selection to the configured chat completions endpoint. Keep credentials server-side. The model cannot run SQL or supply displayed statistics. Classification can still be wrong. Malformed moderation responses and provider failures close production chat temporarily. A missing or rejected commentary response leaves the immediate factual line intact.

Tests use a local mock. Live inference, quota headroom and moderation accuracy require separate evaluation.

## Hosted provider

The deployed Worker uses the Workers AI binding with Llama 3.1 8B Instruct FP8 Fast. Gemini remains selectable by configuring the Worker AI_KEY secret. The Workers AI question classifier returns a label which the server matches against its read-only handlers. Commentary is cached in memory by batter and outcome because these determine all model inputs. A repeated delivery can reuse a previously validated line. Free quota exhaustion can leave factual fallback text and temporarily block chat. Codex assisted with this migration, deployment and hosted checks.
