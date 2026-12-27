import express from "express";
import { WebSocketServer } from "ws";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createMatch } from "./match.js";
const env = process.env;
const db = new DatabaseSync(env.DB_PATH || "match.db");
db.exec(readFileSync("schema.sql", "utf8"));
const stmt = (q) => db.prepare(q);

const { app, since, board, snapshot, tick } = createMatch({
  env,
  stmt,
  broadcast,
  transaction(fn) {
    db.exec("BEGIN");
    try {
      fn();
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  },
});
app.use(express.static("dist"));
const server = app.listen(env.PORT || 3000, () =>
  console.log("Listening", server.address().port),
);
const hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
function broadcast(event) {
  const raw = JSON.stringify(event);
  for (const ws of hub.clients)
    if (ws.readyState === 1 && !ws.replaying) {
      if (ws.bufferedAmount > 4e6) ws.terminate();
      else ws.send(raw);
    }
}
hub.on("connection", (ws, req) => {
  ws.on("error", () => ws.terminate());
  const params = new URL(req.url, "http://localhost").searchParams;
  let cursor = since(params.get("since"));
  if (params.get("matchId") !== "demo" || cursor < 0)
    return ws.close(1008, "Invalid request");
  ws.alive = true;
  ws.on("pong", () => {
    ws.alive = true;
  });
  ws.replaying = true;
  function replay() {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 512000) return setTimeout(replay, 20);
    const rows = stmt(
      "SELECT seq,data FROM balls WHERE seq>? ORDER BY seq LIMIT 100",
    ).all(cursor);
    for (const row of rows) {
      ws.send(row.data);
      cursor = row.seq;
    }
    if (rows.length === 100) return setImmediate(replay);
    ws.replaying = false;
    ws.send(
      JSON.stringify({ type: "sync", ...snapshot(), leaderboard: board() }),
    );
  }
  replay();
});
setInterval(() => {
  for (const ws of hub.clients) {
    if (!ws.alive) ws.terminate();
    else {
      ws.alive = false;
      ws.ping();
    }
  }
}, 30000).unref();
tick();
setInterval(tick, 2500);
