#!/usr/bin/env node
// lichess 게임의 서버 분석 데이터를 요약한다. 사용법: review.mjs <링크> [white|black|사용자명]

const DEFAULT_USER = "duky8n";

function fail(msg) {
  console.log(msg);
  process.exit(1);
}

function parse(arg) {
  const m = arg.trim().match(
    /^https:\/\/lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(white|black))?(?:#\d+)?$/,
  );
  if (!m) fail(`허용되지 않는 링크: ${arg}\n형식: https://lichess.org/[game/]<게임ID>[/white|/black]`);
  return [m[1], m[2] || null];
}

async function fetchGame(gid) {
  const url = `https://lichess.org/game/export/${gid}?evals=true&clocks=true&accuracy=true&division=true&opening=true`;
  let r;
  try {
    r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    fail(`네트워크 오류: ${e.cause?.message || e.message}`);
  }
  if (!r.ok) fail(`API 오류 ${r.status}: ${r.status === 404 ? "게임을 찾을 수 없음" : "잠시 후 다시 시도"}`);
  return r.json();
}

const fmtEval = (a) => {
  if (!a) return "?";
  if ("mate" in a) return `#${a.mate}`;
  if ("eval" in a) return `${a.eval >= 0 ? "+" : ""}${(a.eval / 100).toFixed(2)}`;
  return "?";
};

const fmtClock = (cs) => {
  const s = Math.round(cs / 100);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const [arg, whoArg] = process.argv.slice(2);
if (!arg) fail("사용법: review.mjs <링크> [white|black|사용자명]");
const [gid, urlColor] = parse(arg);
const who = (whoArg || urlColor || DEFAULT_USER).toLowerCase();
const g = await fetchGame(gid);

const analysis = g.analysis;
if (!analysis?.length) fail(`서버 분석 없음: https://lichess.org/${gid} 에서 '컴퓨터 분석 요청' 후 다시 실행`);

const players = g.players;
let me = who;
if (!["white", "black"].includes(who)) {
  me = ["white", "black"].find((c) => players[c].user?.id === who);
  if (!me) fail(`'${who}'가 이 게임의 플레이어가 아님. white/black을 지정`);
}
const opp = me === "white" ? "black" : "white";

const moves = g.moves.split(" ");
const clocks = g.clocks || [];
const clockCfg = g.clock;
const inc = (clockCfg?.increment || 0) * 100;

const name = (c) => {
  const pl = players[c];
  return `${pl.user?.name || (pl.aiLevel ? "AI" : "?")} (${pl.rating ?? "?"})`;
};
const colorOf = (i) => (i % 2 === 0 ? "white" : "black");
const tag = (c) => `${c}${c === me ? "(나)" : ""}`;
const label = (i) => `${Math.floor(i / 2) + 1}${colorOf(i) === "white" ? "." : "..."} ${moves[i]}`;
const link = (i) => `https://lichess.org/${gid}#${i + 1}`;
const p = (s = "") => console.log(s);

// 개요
p("## 개요");
p(`- 게임: https://lichess.org/${gid}/${me}`);
p(`- 백 ${name("white")} vs 흑 ${name("black")} / 관점: ${me}`);
const tc = clockCfg ? ` ${clockCfg.initial / 60}+${clockCfg.increment}` : "";
p(`- ${g.speed}${tc}, ${g.rated ? "rated" : "casual"}, 오프닝: ${g.opening?.name || "?"}`);
p(`- 결과: ${g.winner ? `${g.winner} 승` : "무승부"} / 종료: ${g.status} / ${moves.length} ply`);
if (g.division) p(`- 국면 구분(ply): 중반 시작 ${g.division.middle ?? "-"}, 엔드게임 시작 ${g.division.end ?? "-"}`);

p("\n## 정확도");
for (const c of [me, opp]) {
  const a = players[c].analysis || {};
  const ph = a.phases ? `, 국면별 ${JSON.stringify(a.phases)}` : "";
  p(`- ${tag(c)}: 정확도 ${a.accuracy ?? "?"}%, ACPL ${a.acpl ?? "?"}, ` +
    `부정확 ${a.inaccuracy ?? 0} / 실수 ${a.mistake ?? 0} / 블런더 ${a.blunder ?? 0}${ph}`);
}

// lichess 판정
for (const [c, title] of [[me, "내 판정된 수"], [opp, "상대 판정된 수"]]) {
  p(`\n## ${title} (${c})`);
  const rows = [];
  analysis.forEach((a, i) => {
    if (colorOf(i) !== c || !a.judgment) return;
    const v = a.variation || "";
    rows.push(`- ${label(i)} [${a.judgment.name}] ${fmtEval(analysis[i - 1])} → ${fmtEval(a)}, ` +
      `추천: ${v.split(" ")[0]} (수순: ${v}) ${link(i)}`);
  });
  p(rows.join("\n") || "- 없음");
}

// 놓친 메이트: 1수 메이트를 안 뒀거나, 3수 이내 메이트가 사라짐 (메이트 수 증감은 엔진 편차라 제외)
p("\n## 놓친 메이트 (lichess가 판정하지 않는 항목)");
const missed = [];
for (let i = 1; i < analysis.length; i++) {
  const c = colorOf(i);
  const mateFor = (m) => m != null && (m > 0) === (c === "white");
  const pm = analysis[i - 1].mate;
  if (!mateFor(pm)) continue;
  const stillMate = mateFor(analysis[i].mate);
  if (moves[i].endsWith("#") || Math.abs(pm) > 3 || (stillMate && Math.abs(pm) > 1)) continue;
  missed.push(`- [${tag(c)}] ${label(i)}: 직전 #${Math.abs(pm)} 가능 → 둔 뒤 ${fmtEval(analysis[i])} ${link(i - 1)}`);
}
p(missed.join("\n") || "- 없음");

// 시간
if (clocks.length) {
  p("\n## 시간 사용");
  for (const c of [me, opp]) {
    const mine = [...clocks.keys()].filter((i) => colorOf(i) === c);
    const thinks = mine.slice(1).map((i) => [clocks[i - 2] - clocks[i] + inc, i]);
    const top = thinks.sort((a, b) => b[0] - a[0]).slice(0, 3);
    const last = clocks[mine.at(-1)];
    p(`- ${c}: 마지막 남은 시간 ${last != null ? fmtClock(last) : "?"}, 오래 생각한 수: ` +
      top.map(([t, i]) => `${label(i)} (${Math.round(t / 100)}초)`).join(", "));
  }
}

// 전체 흐름
p("\n## 수별 평가 (평가는 수를 둔 뒤 백 기준, 시계는 둔 뒤 남은 시간)");
for (let i = 0; i < moves.length; i += 2) {
  const cell = (j) => {
    const a = analysis[j];
    const clk = j < clocks.length ? ` ${fmtClock(clocks[j])}` : "";
    return `${label(j)}${a?.judgment ? "!" : ""} [${fmtEval(a)}${clk}]`;
  };
  p([i, i + 1].filter((j) => j < moves.length).map(cell).join("  "));
}
