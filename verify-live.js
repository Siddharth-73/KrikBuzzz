// Read-only fan-out probe. Use a clock synchronized with the server for absolute latency.
import { WebSocket } from "ws";
import assert from "node:assert/strict";
const origin = process.argv[2] || "http://localhost:8793";
const read = async (path) => {
  const r = await fetch(origin + "/api/" + path);
  assert.equal(r.status, 200, path);
  return r.json();
};
assert.deepEqual(await read("health"), { status: "ok" });
const { seq } = (await read("matches")).matches[0];
console.log("Starting sequence", seq);
function watch(since, count) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      origin.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + since,
    );
    const timer = setTimeout(() => {
      ws.terminate();
      reject(Error("Timed out"));
    }, 30000);
    const balls = [];
    ws.on("error", reject);
    ws.on("unexpected-response", (_, res) =>
      reject(Error("Upgrade " + res.statusCode)),
    );
    ws.on("message", (raw) => {
      const b = JSON.parse(raw);
      if (b.type !== "ball") return;
      balls.push({
        seq: b.seq,
        delay: Date.now() - b.created,
        created: b.created,
      });
      if (balls.length === count) {
        clearTimeout(timer);
        ws.close();
        resolve(balls);
      }
    });
  });
}
const fans = await Promise.all(Array.from({ length: 50 }, () => watch(seq, 6)));
for (const fan of fans)
  assert.deepEqual(
    fan.map((b) => b.seq),
    Array.from({ length: 6 }, (_, i) => seq + i + 1),
  );
const delays = fans.flatMap((f) => f.slice(3).map((b) => b.delay));
const gaps = fans[0].slice(1).map((b, i) => b.created - fans[0][i].created);
console.log(
  "50 clients x 6 ordered events. Last three deliveries min/max ms",
  Math.min(...delays),
  Math.max(...delays),
  "intervals",
  gaps,
);
const replay = await watch(seq + 3, 4);
const { balls } = await read("matches/demo/balls?since=" + (seq + 3));
assert.deepEqual(
  replay.map((b) => b.seq),
  balls.slice(0, 4).map((b) => b.seq),
);
console.log(
  "Reconnect through live and REST agree",
  replay.map((b) => b.seq),
);
assert.ok(Math.max(...delays) < 1000);
assert.ok(Math.max(...gaps) <= 3000);
