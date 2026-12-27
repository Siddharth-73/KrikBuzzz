import express from "express";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { fresh, deliver, prediction, buckets, points } from "./game.js";
import { comment, allowed, ask } from "./ai.js";

export function createMatch({
  env,
  stmt,
  transaction,
  broadcast,
  pack = JSON.stringify,
  unpack = JSON.parse,
  cache = new Map(),
  defer = () => {},
}) {
  if (env.NODE_ENV === "production" && !env.JWT_SECRET)
    throw Error("Set JWT_SECRET");
  const secret = env.JWT_SECRET || randomBytes(32);
  if (
    env.ADMIN_EMAIL &&
    env.ADMIN_PASSWORD &&
    !stmt("SELECT id FROM users WHERE email=?").get(
      env.ADMIN_EMAIL.toLowerCase(),
    )
  )
    stmt(
      "INSERT OR IGNORE INTO users(email,name,hash,role) VALUES(?,'Umpire',?,'admin')",
    ).run(
      env.ADMIN_EMAIL.toLowerCase(),
      bcrypt.hashSync(env.ADMIN_PASSWORD, 10),
    );
  let last = unpack(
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
    const now = Date.now();
    if (times.size > 1000)
      for (const [k, v] of times) if (now - v.at(-1) > 60000) times.delete(k);
    const t = (times.get(key) || []).filter((x) => now - x < ms);
    if (t.length >= n) return true;
    times.set(key, [...t, now]);
    return false;
  }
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
    ai: !!(env.AI_KEY || env.AI),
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
  function rows(cursor, high = last?.seq || 0, limit = 100) {
    return stmt(
      "SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?",
    )
      .all(cursor, high, limit)
      .map(({ seq, data }) => ({
        seq,
        data: typeof data === "string" ? data : JSON.stringify(unpack(data)),
      }));
  }
  api.get("/balls", (q, r) => {
    let cursor = since(q.query.since);
    if (cursor < 0) return fail(r, 400, "Invalid cursor");
    const high = last?.seq || 0;
    r.type("json").write('{"balls":[');
    let first = true;
    function batch() {
      if (r.destroyed) return;
      const batchRows = rows(cursor, high, 150);
      if (!batchRows.length) return r.end("]}");
      cursor = batchRows.at(-1).seq;
      const ok = r.write(
        (first ? "" : ",") + batchRows.map((x) => x.data).join(","),
      );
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
    const verdict = await allowed(text, env.AI);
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
    r.json({ answer: await ask(question, state(), env.AI) });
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
  function tick() {
    const outcomes = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6, "Wd", "Nb", "W"];
    const b = deliver(
      state(),
      (last?.seq || 0) + 1,
      outcomes[Math.floor(Math.random() * outcomes.length)],
    );
    b.next = prediction(b.score);
    const key = b.batter + ":" + b.outcome;
    const cached = cache.get(key);
    if (cached) {
      b.commentary = cached;
      b.aiGenerated = true;
    }
    transaction(() => {
      stmt("INSERT INTO balls VALUES(?,?)").run(b.seq, pack(b));
      if (b.complete || b.score.done) {
        const vals = buckets.map((k) => points(k, b.score.overRuns));
        stmt(
          "UPDATE predictions SET points=CASE bucket WHEN '0-5' THEN ? WHEN '6-10' THEN ? ELSE ? END WHERE game=? AND innings=? AND over=? AND points IS NULL",
        ).run(...vals, b.game, b.innings, b.over);
      }
    });
    last = b;
    broadcast(b);
    if (b.complete || b.score.done || b.score.legalBalls <= 1)
      broadcast({ type: "leaderboard", leaderboard: board() });
    if (!cached)
      defer(
        comment(b, env.AI)
          .then((line) => {
            if (!line) return;
            if (env.AI) cache.set(key, line);
            b.commentary = line;
            b.aiGenerated = true;
            stmt("UPDATE balls SET data=? WHERE seq=?").run(pack(b), b.seq);
            broadcast({ type: "commentary", seq: b.seq, commentary: line });
          })
          .catch(() => console.warn("Commentary update failed")),
      );
    return b;
  }

  return {
    app,
    tick,
    snapshot,
    board,
    since,
    rows,
    lastCreated: () => last?.created ?? 0,
  };
}
