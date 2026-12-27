import assert from "node:assert/strict";
import { comment, allowed, infer } from "./ai.js";

if (!process.env.AI_KEY)
  throw Error("Set AI_KEY in .env or the server environment first");
const line = await comment({
  batter: "Arun",
  outcome: 4,
  runs: 4,
  legal: true,
  wicket: false,
});
assert.ok(line, "Missing or invalid commentary");
console.log("Validated commentary", line);
assert.equal(await allowed("Great four!"), true, "Safe chat failed");
assert.equal(
  await allowed("You are worthless and everyone wants you gone."),
  false,
  "Abuse check failed",
);
console.log("Moderation passed");
assert.equal(
  await infer(
    "Select the current innings tool that answers the question.",
    { question: "Who has the highest score among batters?" },
    ["top_scorer", "wickets", "refuse"],
  ),
  "top_scorer",
  "Question routing failed",
);
console.log("Question routing passed");
