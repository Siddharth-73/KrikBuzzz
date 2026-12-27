import React, { useState as use, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
let session = JSON.parse(sessionStorage.getItem("fan") || "null");
async function api(path, data) {
  const r = await fetch(
    "/api/" +
      (path.startsWith("auth") || path === "matches"
        ? path
        : "matches/demo/" + path),
    {
      method: data ? "POST" : "GET",
      body: JSON.stringify(data),
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: "Bearer " + session.token } : {}),
      },
    },
  );
  const json = await r.json();
  if (!r.ok) throw Error(json.error || "Request failed");
  return json;
}
function App() {
  const [fan, F] = use(session?.user),
    [modal, M] = use(false),
    [signup, U] = use(false),
    [tab, T] = use("Predict"),
    [feed, B] = use([]),
    [messages, C] = use([]),
    [rank, R] = use([]),
    [answer, A] = use(""),
    [status, S] = use("Connecting"),
    [err, E] = use(""),
    [busy, P] = use(false),
    [pick, K] = use(null),
    [ai, I] = use(false);
  const b = feed[0],
    s = b?.score,
    n = b?.next;
  useEffect(() => {
    let cursor = 0,
      stopped = false,
      socket,
      timer,
      delay = 1000;
    function retry() {
      if (stopped) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10000);
    }
    async function connect() {
      try {
        S(cursor ? "Reconnecting" : "Connecting");
        if (!cursor) {
          const { matches } = await api("matches");
          cursor = Math.max(0, matches[0].seq - 30);
          I(matches[0].ai);
        }
        if (stopped) return;
        const ws = (socket = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            cursor,
        ));
        ws.onmessage = (e) => {
          const v = JSON.parse(e.data);
          if (v.type === "ball" && v.seq > cursor) {
            if (v.seq !== cursor + 1) return ws.close();
            cursor = v.seq;
            B((old) => [v, ...old].slice(0, 40));
          }
          if (v.type === "sync") {
            delay = 1000;
            S("Live");
            api("chat")
              .then((x) =>
                C((old) =>
                  [
                    ...new Map(
                      [...old, ...x.messages].map((m) => [m.id, m]),
                    ).values(),
                  ]
                    .sort((a, b) => a.id - b.id)
                    .slice(-50),
                ),
              )
              .catch(() => E("Could not load chat"));
          }
          if (v.leaderboard) R(v.leaderboard);
          if (v.type === "chat") C((old) => [...old, v].slice(-50));
          if (v.type === "commentary")
            B((old) =>
              old.map((o) =>
                o.seq === v.seq ? { ...o, commentary: v.commentary } : o,
              ),
            );
        };
        ws.onclose = () => {
          S("Reconnecting");
          retry();
        };
      } catch {
        S("Retrying");
        retry();
      }
    }
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  async function run(fn) {
    if (!fan && !modal) {
      M(true);
      return;
    }
    E("");
    P(true);
    try {
      await fn();
    } catch (e) {
      E(e.message);
    } finally {
      P(false);
    }
  }
  function save(x) {
    session = x;
    sessionStorage.setItem("fan", JSON.stringify(x));
    F(x?.user);
    M(false);
    K(null);
    E("");
  }
  const key = n && [n.game, n.innings, n.over].join("-");
  const history = feed
    .filter(
      (x) => x.game === b.game && x.innings === b.innings && x.over === b.over,
    )
    .reverse();
  return (
    <main>
      <header>
        <strong>
          <img src="/mark.svg" width="25" height="25" alt="" /> Krik
          <span>Buzzz</span>
        </strong>
        <small role="status">● {status}</small>
        <button onClick={() => (fan ? save(null) : M(true))}>
          {fan ? "Sign out" : "Sign in"}
        </button>
      </header>
      {!b ? (
        <p role="status">Loading the match… {status}</p>
      ) : (
        <>
          <section className="hero">
            <div className="label">
              T20 • DEMO {s.game} / INNINGS {s.innings}
              <em>DEL vs MUM</em>
            </div>
            <h1>
              {s.team}{" "}
              <span>
                {s.runs}/{s.wickets}
              </span>{" "}
              <small>({s.overs})</small>
            </h1>
            <div>
              Run rate <b>{s.runRate.toFixed(2)}</b>　
              {s.target ? "Target " + s.target : "Batting first"}
            </div>
            {s.requiredRunRate != null && (
              <div>
                Need <b>{s.requiredRuns}</b> from {120 - s.legalBalls} balls ·
                Required rate {s.requiredRunRate.toFixed(2)}
              </div>
            )}
            <hr />
            <div className="row">
              <small>Over {b.over}</small>
              {history.map((x) => (
                <mark className={"o" + x.outcome} key={x.seq}>
                  {x.outcome}
                </mark>
              ))}
            </div>
            {s.done && (
              <p>
                {!s.target
                  ? "Innings complete"
                  : s.runs >= s.target
                    ? "Mumbai win"
                    : s.runs === s.target - 1
                      ? "Match tied"
                      : "Delhi win"}
              </p>
            )}
          </section>
          <div className="layout">
            <section className="panel">
              <nav>
                {["Predict", "Ranks", "Chat", "Ask"].map((x) => (
                  <button
                    key={x}
                    aria-pressed={tab === x}
                    onClick={() => {
                      T(x);
                      E("");
                    }}
                  >
                    {x}
                  </button>
                ))}
              </nav>
              {tab === "Predict" && (
                <>
                  <h2>How many runs?</h2>
                  <p>
                    Innings {n.innings} · Over {n.over} ·{" "}
                    {pick?.key === key
                      ? "Locked in"
                      : "Pick before the first ball"}
                  </p>
                  <div className="row">
                    {["0-5", "6-10", "11+"].map((bucket) => (
                      <button
                        className="pick"
                        aria-pressed={
                          pick?.key === key && pick.bucket === bucket
                        }
                        disabled={
                          busy || pick?.key === key || status !== "Live"
                        }
                        key={bucket}
                        onClick={() =>
                          run(async () => {
                            await api("predictions", { ...n, bucket });
                            K({ key, bucket });
                          })
                        }
                      >
                        {bucket}
                      </button>
                    ))}
                  </div>
                  <p>Exact +10 pts　Adjacent +3 pts</p>
                </>
              )}
              {tab === "Ranks" && (
                <>
                  <h2>Leaderboard</h2>
                  {!rank.length && (
                    <p>Scores appear after a predicted over ends.</p>
                  )}
                  {rank.map((x, i) => (
                    <p key={x.id} className={x.id === fan?.id ? "me" : ""}>
                      <strong className={i < 3 ? "podium" : ""}>
                        {i + 1}.
                      </strong>{" "}
                      {x.name} {x.id === fan?.id ? "(you)" : ""}
                      <em>{x.points} pts</em>
                    </p>
                  ))}
                </>
              )}
              {["Ask", "Chat"].includes(tab) && (
                <div key={tab}>
                  <h2>{tab === "Ask" ? "Ask the match" : "Fan chat"}</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = e.currentTarget;
                      run(async () => {
                        const text = f.elements.entry.value;
                        if (tab === "Ask")
                          A((await api("ask", { question: text })).answer);
                        else await api("chat", { text });
                        f.reset();
                      });
                    }}
                  >
                    <div className="row">
                      <input
                        required
                        name="entry"
                        aria-label={tab}
                        maxLength={tab === "Ask" ? 240 : 300}
                        placeholder={
                          tab === "Ask"
                            ? "Who is the top scorer?"
                            : "Write a message…"
                        }
                      />
                      <button disabled={busy}>{busy ? "…" : "Send"}</button>
                    </div>
                  </form>
                  {tab === "Ask" ? (
                    <>
                      <div className="row prompts">
                        {[
                          "Top scorer?",
                          "Current run rate?",
                          "Wickets fallen?",
                          "What’s the target?",
                        ].map((question) => (
                          <button
                            key={question}
                            disabled={busy}
                            onClick={() =>
                              run(async () =>
                                A(
                                  (
                                    await api("ask", {
                                      question: question.replace("’", "'"),
                                    })
                                  ).answer,
                                ),
                              )
                            }
                          >
                            {question}
                          </button>
                        ))}
                      </div>
                      <p role="status">
                        {answer ||
                          "Ask about this innings, the score or run rate."}
                      </p>
                    </>
                  ) : (
                    <div className="chat">
                      {!messages.length && <p>Start the conversation.</p>}
                      {messages
                        .slice()
                        .reverse()
                        .map((x) => (
                          <p key={x.id}>
                            <b>{x.name} </b>
                            {x.text}{" "}
                            <small>
                              {new Date(x.created).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </small>
                          </p>
                        ))}
                    </div>
                  )}
                </div>
              )}
              {!modal && err && <p role="alert">{err}</p>}
            </section>
            <article>
              <h2>Ball by ball</h2>
              {feed.map((x, i) => (
                <div className="event" key={x.seq}>
                  <small>
                    {x.over - 1}.{x.ball}
                  </small>
                  <mark className={"o" + x.outcome}>{x.outcome}</mark>
                  <div>
                    {x.commentary}
                    <p>
                      {x.score.team} · {x.score.runs}/{x.score.wickets}
                    </p>
                  </div>
                </div>
              ))}
            </article>
          </div>
          <footer>
            Simulated match •{" "}
            {ai
              ? "AI configured · fallback available"
              : "Local mode · AI key missing"}
          </footer>
        </>
      )}
      {modal && (
        <dialog
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onCancel={() => M(false)}
          aria-label="Account"
        >
          <button
            style={{ float: "right" }}
            aria-label="Close"
            onClick={() => {
              M(false);
              E("");
            }}
          >
            ×
          </button>
          <h2>{signup ? "Create account" : "Sign in"}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              run(async () =>
                save(await api(signup ? "auth/signup" : "auth/login", data)),
              );
            }}
          >
            {signup && (
              <label>
                Name
                <input required maxLength="40" name="name" />
              </label>
            )}
            <label>
              Email
              <input name="email" required type="email" />
            </label>
            <label>
              Password
              <input name="password" required type="password" minLength="6" />
            </label>
            {err && <p role="alert">{err}</p>}
            <button disabled={busy} className="primary">
              {signup ? "Join" : "Continue"}
            </button>
            <button
              type="button"
              onClick={() => {
                U(!signup);
                E("");
              }}
            >
              {signup ? "Sign in" : "Create account"}
            </button>
          </form>
        </dialog>
      )}
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
