export const buckets = ["0-5", "6-10", "11+"];
export const points = (bucket, total) =>
  [10, 3, 0][
    Math.abs(buckets.indexOf(bucket) - (total <= 5 ? 0 : total <= 10 ? 1 : 2))
  ];
const rosters = [
  [
    "Arun",
    "Dev",
    "Aman",
    "Sai",
    "Ravi",
    "Yash",
    "Rohan",
    "Rahul",
    "Harsh",
    "Kabir",
    "Nitin",
  ],
  [
    "Adi",
    "Sam",
    "Jay",
    "Vijay",
    "Aryan",
    "Varun",
    "Manav",
    "Vikram",
    "Ishaan",
    "Kunal",
    "Shiv",
  ],
];
export function fresh(game = 1, innings = 1, target = null) {
  return {
    game,
    innings,
    target,
    team: innings === 1 ? "Delhi" : "Mumbai",
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    strike: 0,
    other: 1,
    overRuns: 0,
    batters: {},
    done: false,
  };
}
export function next(s) {
  if (!s.done) return s;
  return s.innings === 1 ? fresh(s.game, 2, s.runs + 1) : fresh(s.game + 1);
}
export function prediction(s) {
  const n = next(s),
    over = Math.floor(n.legalBalls / 6) + 1 + (n.started ? 1 : 0);
  if (over > 20)
    return n.innings === 1
      ? { game: n.game, innings: 2, over: 1 }
      : { game: n.game + 1, innings: 1, over: 1 };
  return { game: n.game, innings: n.innings, over };
}
export function deliver(prev, seq, outcome) {
  const s = structuredClone(next(prev));
  const over = Math.floor(s.legalBalls / 6) + 1,
    batter = rosters[s.innings - 1][s.strike];
  const legal = !["Wd", "Nb"].includes(outcome),
    wicket = outcome === "W";
  const runs = legal ? (wicket ? 0 : Number(outcome)) : 1;
  if (!s.started) s.overRuns = 0;
  s.runs += runs;
  s.overRuns += runs;
  s.batters[batter] = (s.batters[batter] ?? 0) + (legal ? runs : 0);
  if (legal) s.legalBalls++;
  if (wicket) s.strike = ++s.wickets + 1;
  const complete = legal && s.legalBalls % 6 === 0;
  if ((legal && runs % 2 === 1) !== complete)
    [s.strike, s.other] = [s.other, s.strike];
  s.started = !complete;
  s.done =
    s.wickets === 10 ||
    s.legalBalls === 120 ||
    !!(s.target && s.runs >= s.target);
  s.overs = Math.floor(s.legalBalls / 6) + "." + (s.legalBalls % 6);
  s.runRate = s.legalBalls ? +((s.runs * 6) / s.legalBalls).toFixed(2) : 0;
  s.requiredRuns = s.target ? Math.max(0, s.target - s.runs) : null;
  s.requiredRunRate =
    s.target && !s.done
      ? +((6 * s.requiredRuns) / (120 - s.legalBalls)).toFixed(2)
      : null;
  const detail =
    {
      Wd: "Wide, one extra",
      Nb: "No ball, one extra",
      W: "Out, caught",
      0: "Dot ball",
      4: "Four",
      6: "Six",
    }[outcome] || runs + " run" + (runs === 1 ? "" : "s");
  return {
    type: "ball",
    matchId: "demo",
    seq,
    game: s.game,
    innings: s.innings,
    over,
    ball: ((s.legalBalls - Number(legal)) % 6) + 1,
    batter,
    runs,
    legal,
    wicket,
    outcome,
    score: s,
    complete,
    commentary: batter + " · " + detail,
    created: Date.now(),
  };
}
