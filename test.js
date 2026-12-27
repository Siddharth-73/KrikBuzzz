import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { WebSocket } from "ws";
import { fresh, deliver, prediction, points, buckets } from "./game.js";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("extras, locks, runs, rate, innings, restart and scoring", () => {
  let s = fresh();
  for (const [i, x] of ["Wd", "Nb", 1, 2, 0, 4, "W", 6].entries()) {
    s = deliver(s, i + 1, x).score;
    assert.equal(prediction(s).over, 2);
  }
  assert.equal(s.runs, 15);
  assert.equal(s.overs, "1.0");
  assert.equal(s.runRate, 15);
  assert.equal(s.wickets, 1);
  for (let i = 0; i < 114; i++) s = deliver(s, i + 9, 0).score;
  s = deliver(s, 123, 6).score;
  assert.equal(s.target, 16);
  assert.equal(s.innings, 2);
  for (let i = 0; i < 3; i++) s = deliver(s, 124 + i, 6).score;
  assert.equal(s.game, 2);
  for (const [i, r] of [5, 6, 10, 11].entries())
    assert.deepEqual(
      buckets.map((b) => points(b, r)),
      [
        [10, 3, 0],
        [3, 10, 3],
        [3, 10, 3],
        [0, 3, 10],
      ][i],
    );
});
test(
  "contract, AI adapter, persistence, concurrent predictions, 50 fans and ordered reconnect",
  { timeout: 120000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "krik-"));
    const mock = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { tools, messages } = JSON.parse(raw);
      const data = JSON.parse(messages[1].content);
      const moderation = messages[0].content.startsWith("Classify");
      if (!tools && !moderation) await sleep(200);
      res.end(
        JSON.stringify({
          choices: [
            {
              message: tools
                ? {
                    tool_calls: [
                      {
                        function: {
                          name: raw.includes("scorer?")
                            ? "top_scorer"
                            : "refuse",
                        },
                      },
                    ],
                  }
                : {
                    content: moderation
                      ? raw.includes("badword")
                        ? "BLOCK"
                        : "SAFE"
                      : data.batter + " " + data.phrases[0] + ".",
                  },
            },
          ],
        }),
      );
    }).listen(0);
    await once(mock, "listening");
    let child, base;
    const sockets = [];
    t.after(() => {
      for (const w of sockets) w.terminate();
      child?.kill();
      mock.close();
      rmSync(dir, { force: true, recursive: true });
    });
    async function boot() {
      child = spawn(process.execPath, ["server.js"], {
        env: {
          ...process.env,
          PORT: "0",
          ADMIN_EMAIL: "a@test.in",
          ADMIN_PASSWORD: "secret12",
          DB_PATH: join(dir, "db"),
          AI_KEY: "mock",
          AI_URL: "http://127.0.0.1:" + mock.address().port,
        },
        stdio: ["ignore", "pipe", "inherit"],
      });
      const [buf] = await once(child.stdout, "data");
      base = "http://127.0.0.1:" + buf.toString().trim().split(" ").at(-1);
    }
    await boot();
    async function call(path, data, token, status = 200) {
      const r = await fetch(
        base +
          "/api/" +
          (path.includes("/") || ["health", "matches"].includes(path)
            ? path
            : "matches/demo/" + path),
        {
          method: data ? "POST" : "GET",
          body: JSON.stringify(data),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
        },
      );
      const j = await r.json();
      assert.equal(r.status, status, path + JSON.stringify(j).slice(0, 100));
      return j;
    }
    assert.deepEqual(await call("health"), { status: "ok" });
    const creds = {
      name: "Fan",
      email: "fan@test.in",
      password: "pass123",
      role: "admin",
    };
    const { user, token } = await call("auth/signup", creds);
    assert.equal(user.role, "fan");
    assert.equal(user.hash, undefined);
    await call("auth/signup", { ...creds, email: " FAN@test.in " }, null, 409);
    await call("predictions", { innings: 1, over: 2, bucket: "7" }, token, 400);
    await call("simulate", {}, token, 403);
    await call("simulate", {}, null, 401);
    const admin = (
      await call("auth/login", { email: "a@test.in", password: "secret12" })
    ).token;
    const snap = async () => (await call("matches")).matches[0];
    const cur = await snap();
    const fans = await Promise.all(
      Array.from({ length: 50 }, async () => {
        const ws = new WebSocket(
          base.replace("http", "ws") + "/ws?matchId=demo&since=" + cur.seq,
        );
        sockets.push(ws);
        const events = [];
        ws.on("message", (raw) =>
          events.push({ ...JSON.parse(raw), received: Date.now() }),
        );
        await once(ws, "message");
        return events;
      }),
    );
    const wait = async (f) => {
      for (let i = 0; i < 250; i++) {
        if (f()) return;
        await sleep(20);
      }
      throw Error("event timeout");
    };
    await wait(() =>
      fans.every((a) => a.filter((v) => v.type === "ball").length >= 2),
    );
    for (const events of fans)
      assert.deepEqual(
        events
          .filter((e) => e.type === "ball")
          .slice(0, 2)
          .map((e) => e.seq),
        [cur.seq + 1, cur.seq + 2],
      );
    const times = fans.flatMap((a) =>
      a.filter((v) => v.type === "ball").map((v) => v.received - v.created),
    );
    console.log(
      "50 local fans, deliveries",
      times.length,
      "max ms",
      Math.max(...times),
    );
    assert.ok(Math.max(...times) < 1000);
    sockets[0].close();
    const cursor = fans[0].filter((v) => v.type === "ball").at(-1).seq;
    const n = (await snap()).next;
    const input = { innings: n.innings, over: n.over, bucket: "6-10" };
    const post = () =>
      fetch(base + "/api/matches/demo/predictions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(input),
      });
    assert.deepEqual(
      (await Promise.all([post(), post()])).map((x) => x.status).sort(),
      [200, 409],
    );
    let b;
    for (let i = 0; i < 35; i++) {
      b = await call("simulate", {}, admin);
      if (b.over === n.over && b.complete) break;
    }
    assert.equal(
      (await call("leaderboard")).leaderboard[0].points,
      points("6-10", b.score.overRuns),
    );
    await call("predictions", input, token, 409);
    const history = (await call("balls?since=" + cursor)).balls;
    assert.ok(history.length > 1);
    const replay = new WebSocket(
      base.replace("http", "ws") + "/ws?matchId=demo&since=" + cursor,
    );
    sockets.push(replay);
    const seen = [];
    replay.on("message", (raw) => {
      const v = JSON.parse(raw);
      if (v.type === "ball") seen.push(v.seq);
    });
    await wait(() => seen.length >= history.length);
    assert.deepEqual(
      seen.slice(0, history.length),
      history.map((x) => x.seq),
    );
    await wait(() => fans[1].some((x) => x.type === "commentary"));
    await call("chat", { text: "badword" }, token, 422);
    for (let i = 0; i < 4; i++)
      await call("chat", { text: "great shot" }, token);
    await call("chat", { text: "again" }, token, 429);
    await wait(() => fans[1].some((x) => x.type === "chat"));
    assert.match(
      (await call("ask", { question: "Who is the top scorer?" }, token)).answer,
      /leads/,
    );
    assert.match(
      (await call("ask", { question: "Tomorrow weather?" }, token)).answer,
      /can’t/,
    );
    child.kill();
    await once(child, "exit");
    await boot();
    assert.ok((await snap()).seq > b.seq);
    await call("auth/login", creds);
    assert.equal((await call("chat")).messages.length, 4);
    assert.ok((await call("balls?since=0")).balls.some((x) => x.aiGenerated));
  },
);
test("chase rate, extra on match point and last-ball tie", () => {
  const s = deliver(fresh(1, 2, 7), 1, 6).score;
  assert.equal(s.requiredRuns, 1);
  assert.equal(s.requiredRunRate, 0.05);
  const finish = deliver(s, 2, "Wd").score;
  assert.equal(finish.done, true);
  assert.equal(finish.requiredRunRate, null);
  assert.equal(finish.legalBalls, 1);
  const tie = deliver({ ...s, legalBalls: 119 }, 3, 0).score;
  assert.equal(tie.done, true);
  assert.equal(tie.requiredRunRate, null);
  assert.equal(tie.overs, "20.0");
});
