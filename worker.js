import { DurableObject } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { createMatch } from "./match.js";
import schema from "./schema.sql";

// Route each HTTP request to its object's Express app without sharing state between instances.
const current = new AsyncLocalStorage();
createServer((req, res) => current.getStore()(req, res)).listen(8080);
const demo = (env) => env.MATCH.getByName("demo", { locationHint: "apac" });
export default {
  fetch(request, env) {
    return demo(env).fetch(request);
  },
  async scheduled(event, env) {
    await demo(env).ensureAlarm();
  },
};

function statements(sql) {
  return (query) => {
    const exec = (...args) => sql.exec(query, ...args);
    return {
      get: (...args) => exec(...args).toArray()[0],
      all: (...args) => exec(...args).toArray(),
      run(...args) {
        const changes = exec(...args).rowsWritten;
        return {
          changes,
          get lastInsertRowid() {
            return sql.exec("SELECT last_insert_rowid() AS id").one().id;
          },
        };
      },
    };
  };
}
const interval = 2500;
export class MatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const storage = ctx.storage;
    storage.sql.exec(schema.slice(schema.indexOf("CREATE TABLE")));
    this.live = new Set();
    this.match = createMatch({
      env,
      stmt: statements(storage.sql),
      transaction: (fn) => storage.transactionSync(fn),
      pack: (b) => deflateRawSync(JSON.stringify(b)),
      unpack: (data) =>
        JSON.parse(
          typeof data === "string"
            ? data
            : inflateRawSync(new Uint8Array(data)).toString(),
        ),
      broadcast: (event) => {
        const raw = JSON.stringify(event);
        for (const socket of this.live) {
          try {
            if (socket.bufferedAmount > 4000000)
              socket.close(1013, "Reconnect");
            else socket.send(raw);
          } catch {
            this.live.delete(socket);
          }
        }
      },
      defer: (task) => ctx.waitUntil(task),
    });
    ctx.blockConcurrencyWhile(() => this.ensureAlarm());
  }
  async ensureAlarm() {
    const storage = this.ctx.storage;
    const time = await storage.getAlarm();
    if (time === null || time < Date.now() - 10000)
      await storage.setAlarm(Date.now() + 100);
  }
  async alarm(info) {
    // A retry can arrive after the first invocation committed a delivery.
    if (info?.isRetry && this.match.lastCreated() >= info.scheduledTime) {
      await this.ensureAlarm();
      return;
    }
    const now = Date.now();
    const next = Math.max(now + 2000, (this.nextDue || now) + interval);
    this.nextDue = next;
    await this.ctx.storage.setAlarm(next);
    this.match.tick();
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/ws")
      return current.run(this.match.app, () =>
        handleAsNodeRequest(8080, request),
      );
    const cursor = this.match.since(url.searchParams.get("since"));
    if (
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
      url.searchParams.get("matchId") !== "demo" ||
      cursor < 0 ||
      cursor > this.match.snapshot().seq
    )
      return Response.json({ error: "Invalid subscription" }, { status: 400 });
    const [client, socket] = Object.values(new WebSocketPair());
    socket.accept();
    const remove = () => this.live.delete(socket);
    socket.addEventListener("close", remove);
    socket.addEventListener("error", remove);
    socket.addEventListener("message", () => socket.close(1008, "Read only"));
    this.ctx.waitUntil(
      this.replay(socket, cursor).catch(() =>
        socket.close(1011, "Replay failed"),
      ),
    );
    return new Response(null, { status: 101, webSocket: client });
  }
  async replay(socket, cursor) {
    while (socket.readyState === 1) {
      if (socket.bufferedAmount > 512000) {
        await scheduler.wait(25);
        continue;
      }
      const rows = this.match.rows(cursor);
      for (const row of rows) {
        socket.send(row.data);
        cursor = row.seq;
      }
      if (rows.length < 100) {
        this.live.add(socket);
        socket.send(
          JSON.stringify({
            type: "sync",
            ...this.match.snapshot(),
            leaderboard: this.match.board(),
          }),
        );
        return;
      }
      await scheduler.wait(1);
    }
  }
}
