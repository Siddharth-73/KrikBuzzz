import express from "express";
import { WebSocketServer } from "ws";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { fresh, deliver, prediction, buckets, points } from "./game.js";
import { comment, allowed, ask } from "./ai.js";
const env = process.env;
if (env.NODE_ENV === "production" && !env.JWT_SECRET)
  throw Error("Set JWT_SECRET");
const secret = env.JWT_SECRET || randomBytes(32);
const db = new DatabaseSync(env.DB_PATH || "match.db");
db.exec(readFileSync("schema.sql", "utf8"));
const stmt = (q) => db.prepare(q);
if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD)
  stmt(
    "INSERT OR IGNORE INTO users(email,name,hash,role) VALUES(?,'Umpire',?,'admin')",
  ).run(env.ADMIN_EMAIL.toLowerCase(), bcrypt.hashSync(env.ADMIN_PASSWORD, 10));
let last = JSON.parse(
  stmt("SELECT data FROM balls ORDER BY seq DESC LIMIT 1").get()?.data ||
    "null",
);
const state = () => last?.score || fresh();
if (
  env.ADMIN_EMAIL &&
  env.ADMIN_PASSWORD &&
  stmt("SELECT role FROM users WHERE email=?").get(
    env.ADMIN_EMAIL.toLowerCase(),
  )?.role !== "admin"
)
  throw Error("Admin email belongs to a fan");
const app = express();
app.use(express.json({ limit: "8kb" }));
const fail = (r, status, error) => r.status(status).json({ error });
const clean = (v, n) =>
  typeof v === "string" && v.trim().length <= n ? v.trim() : "";
const times = new Map();
function limited(key, n, ms) {
  const now = Date.now(),
    t = (times.get(key) || []).filter((x) => now - x < ms);
  if (t.length >= n) return true;
  times.set(key, [...t, now]);
  return false;
}
setInterval(() => {
  for (const [k, v] of times)
    if (Date.now() - v.at(-1) > 60000) times.delete(k);
}, 60000).unref();
app.get("/api/health", (q, r) => r.json({ status: "ok" }));
app.post(["/api/auth/signup", "/api/auth/login"], async (q, r) => {
  const { email: e, password: p, name: n } = q.body || {},
    email = clean(e, 200).toLowerCase(),
    name = clean(n, 40);
  if (
    !/^\S+@\S+\.\S+$/.test(email) ||
    typeof p !== "string" ||
    !p ||
    Buffer.byteLength(p) > 72
  )
    return fail(r, 400, "Check email and password");
  if (limited("auth" + email, 15, 60000))
    return fail(r, 429, "Try again later");
  if (q.path.endsWith("signup")) {
    if (!name || p.length < 6)
      return fail(r, 400, "Name and 6+ character password required");
    if (
      !stmt(
        "INSERT OR IGNORE INTO users(email,name,hash,role) VALUES(?,?,?,'fan')",
      ).run(email, name, await bcrypt.hash(p, 10)).changes
    )
      return fail(r, 409, "Email already registered");
  }
  const row = stmt("SELECT * FROM users WHERE email=?").get(email);
  if (!row || !(await bcrypt.compare(p, row.hash)))
    return fail(r, 401, "Invalid credentials");
  const { hash, ...user } = row;
  r.json({
    token: jwt.sign({ id: user.id }, secret, { expiresIn: "7d" }),
    user,
  });
});
function auth(q, r, next) {
  try {
    const { id } = jwt.verify(
      q.headers.authorization?.match(/^Bearer (.+)$/)?.[1],
      secret,
      { algorithms: ["HS256"] },
    );
    q.user = stmt("SELECT id,name,role FROM users WHERE id=?").get(id);
    if (q.user) return next();
  } catch {}
  fail(r, 401, "Sign in first");
}
const snapshot = () => ({
  id: "demo",
  status: "live",
  seq: last?.seq || 0,
  score: state(),
  next: prediction(state()),
  ai: !!env.AI_KEY,
});
app.get("/api/matches", (q, r) => r.json({ matches: [snapshot()] }));
const api = express.Router();
app.use(
  "/api/matches/:id",
  (q, r, next) =>
    q.params.id === "demo" ? next() : fail(r, 404, "Unknown match"),
  api,
);
const since = (v) =>
  /^\d+$/.test(v ?? "0") && Number.isSafeInteger(Number(v ?? 0))
    ? Number(v ?? 0)
    : -1;
api.get("/balls", (q, r) => {
  let cursor = since(q.query.since);
  if (cursor < 0) return fail(r, 400, "Invalid cursor");
  const high = last?.seq || 0;
  r.type("json").write('{"balls":[');
  let first = true;
  function batch() {
    if (r.destroyed) return;
    const rows = stmt(
      "SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 150",
    ).all(cursor, high);
    if (!rows.length) return r.end("]}");
    cursor = rows.at(-1).seq;
    const ok = r.write((first ? "" : ",") + rows.map((x) => x.data).join(","));
    first = false;
    if (ok) setImmediate(batch);
    else r.once("drain", batch);
  }
  batch();
});
const board = () =>
  stmt(
    "SELECT u.id,u.name,sum(p.points) points FROM predictions p JOIN users u ON u.id=p.user WHERE p.game=? AND p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC,u.id",
  ).all(state().game);
api.get("/leaderboard", (q, r) => r.json({ leaderboard: board() }));
api.post("/predictions", auth, (q, r) => {
  const { innings, over, bucket, game } = q.body || {},
    n = prediction(state());
  if (!buckets.includes(bucket)) return fail(r, 400, "Invalid bucket");
  if (
    n.innings !== innings ||
    n.over !== over ||
    (game != null && game !== n.game)
  )
    return fail(r, 409, "Over locked or not next");
  if (
    !stmt("INSERT OR IGNORE INTO predictions VALUES(?,?,?,?,?,NULL)").run(
      q.user.id,
      n.game,
      innings,
      over,
      bucket,
    ).changes
  )
    return fail(r, 409, "Already predicted");
  r.json({ ...n, bucket });
});
api.get("/chat", (q, r) =>
  r.json({
    messages: stmt(
      "SELECT m.id,name,text,created FROM messages m JOIN users u ON m.user=u.id ORDER BY m.id DESC LIMIT 50",
    )
      .all()
      .reverse(),
  }),
);
api.post("/chat", auth, async (q, r) => {
  const text = clean(
    clean(q.body?.text, 300).normalize("NFKC").replace(/\s+/gu, " "),
    300,
  );
  if (!text) return fail(r, 400, "Use 1–300 characters");
  if (limited("chat" + q.user.id, 5, 10000))
    return fail(r, 429, "Five messages per 10 seconds");
  const verdict = await allowed(text);
  if (verdict === null)
    return fail(r, 503, "Moderation unavailable. Please retry.");
  if (!verdict) return fail(r, 422, "Message blocked");
  const created = Date.now(),
    id = stmt("INSERT INTO messages(user,text,created) VALUES(?,?,?)").run(
      q.user.id,
      text,
      created,
    ).lastInsertRowid;
  const message = { type: "chat", name: q.user.name, text, created, id };
  broadcast(message);
  r.json(message);
});
api.post("/ask", auth, async (q, r) => {
  const question = clean(q.body?.question, 240);
  if (!question) return fail(r, 400, "Enter a short question");
  if (limited("ask" + q.user.id, 12, 60000))
    return fail(r, 429, "Try again in a minute");
  r.json({ answer: await ask(question, state()) });
});
api.post("/simulate", auth, (q, r) =>
  q.user.role === "admin" ? r.json(tick()) : fail(r, 403, "Admin only"),
);
app.use("/api", (q, r) => fail(r, 404, "Unknown endpoint"));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  fail(res, status, status >= 500 ? "Server error" : "Invalid request body");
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
function tick() {
  const outcomes = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6, "Wd", "Nb", "W"];
  const b = deliver(
    state(),
    (last?.seq || 0) + 1,
    outcomes[Math.floor(Math.random() * outcomes.length)],
  );
  b.next = prediction(b.score);
  db.exec("BEGIN");
  try {
    stmt("INSERT INTO balls VALUES(?,?)").run(b.seq, JSON.stringify(b));
    if (b.complete || b.score.done) {
      const vals = buckets.map((k) => points(k, b.score.overRuns));
      stmt(
        "UPDATE predictions SET points=CASE bucket WHEN '0-5' THEN ? WHEN '6-10' THEN ? ELSE ? END WHERE game=? AND innings=? AND over=? AND points IS NULL",
      ).run(...vals, b.game, b.innings, b.over);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  last = b;
  broadcast(b);
  if (b.complete || b.score.done || b.score.legalBalls <= 1)
    broadcast({ type: "leaderboard", leaderboard: board() });
  comment(b)
    .then((line) => {
      if (!line) return;
      b.commentary = line;
      b.aiGenerated = true;
      stmt("UPDATE balls SET data=? WHERE seq=?").run(JSON.stringify(b), b.seq);
      broadcast({ type: "commentary", seq: b.seq, commentary: line });
    })
    .catch(console.error);
  return b;
}
tick();
setInterval(tick, 2500);
