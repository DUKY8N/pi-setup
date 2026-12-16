#!/usr/bin/env node
import { exitWithMessage, parseGameLink, fetchGame, hasStandardRules } from "./lichess.mjs";
import { Chess, materialBalance, findMatesInOne, changesCausedBy, unavoidableLoss } from "./position.mjs";
import { describeHanging, describePinBriefly } from "./describe.mjs";

const DEFAULT_USER = "duky8n";
const USAGE = "사용법: review.mjs <링크> [white|black|사용자명]";
const LINK_FORMAT = "https://lichess.org/[game/]<게임ID>[/white|/black]";
const ANALYSIS_QUERY = "evals=true&clocks=true&accuracy=true&division=true&opening=true";

const SIDES = ["white", "black"];
const SERIOUS_JUDGMENTS = ["Mistake", "Blunder"];
const JUDGMENT_MARK = { Inaccuracy: "?!", Mistake: "?", Blunder: "??" };

const ACTUAL_LINE_PLIES = 6;
const EXTRA_PLIES_TO_SETTLE_EXCHANGE = 4;
const RECOMMENDED_PLIES_SHOWN = 6;
const MISSED_MATE_MAX_DISTANCE = 3;
const LONGEST_THINKS_SHOWN = 3;
const EVAL_SAMPLE_INTERVAL_PLIES = 10;
const NO_BOARD_CHANGE = "걸린 기물·핀 변화 없음";

const print = (text = "") => console.log(text);
const signed = (number) => (number > 0 ? `+${number}` : `${number}`);
const isCapture = (san) => san.includes("x");
const isKingMove = (san) => san.startsWith("K") || san.startsWith("O-O");
const plyCount = (plies) => `${plies}ply=${plies / 2}수`;
const splitLine = (variation) => (variation || "").split(" ").filter(Boolean);

function formatEval(analysisEntry) {
  if (!analysisEntry) return "?";
  if ("mate" in analysisEntry) return analysisEntry.mate === 0 ? "메이트" : `#${analysisEntry.mate}`;
  if ("eval" in analysisEntry) {
    const pawns = (analysisEntry.eval / 100).toFixed(2);
    return `${analysisEntry.eval >= 0 ? "+" : ""}${pawns}`;
  }
  return "?";
}

function formatClock(centiseconds) {
  const seconds = Math.round(centiseconds / 100);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function readArguments() {
  const [link, requestedPerspective] = process.argv.slice(2);
  if (!link) exitWithMessage(USAGE);
  const parsed = parseGameLink(link);
  if (!parsed) exitWithMessage(`허용되지 않는 링크: ${link}\n형식: ${LINK_FORMAT}`);
  const perspective = (requestedPerspective || parsed.side || DEFAULT_USER).toLowerCase();
  return { gameId: parsed.gameId, perspective };
}

function resolveMySide(perspective, players) {
  if (SIDES.includes(perspective)) return perspective;
  const sideOfUser = SIDES.find((side) => players[side].user?.id === perspective);
  if (!sideOfUser) exitWithMessage(`'${perspective}'가 이 게임의 플레이어가 아님. white/black을 지정`);
  return sideOfUser;
}

function replayFens(game, sans) {
  if (!hasStandardRules(game)) return null;
  try {
    const chess = new Chess(game.initialFen || undefined);
    const fens = [chess.fen()];
    for (const san of sans) {
      chess.move(san);
      fens.push(chess.fen());
    }
    return fens;
  } catch {
    return null;
  }
}

const { gameId, perspective } = readArguments();
const game = await fetchGame(gameId, ANALYSIS_QUERY);
const analysis = game.analysis;
if (!analysis?.length) {
  exitWithMessage(`서버 분석 없음: https://lichess.org/${gameId} 에서 '컴퓨터 분석 요청' 후 다시 실행`);
}

const players = game.players;
const mySide = resolveMySide(perspective, players);
const opponentSide = mySide === "white" ? "black" : "white";
const moves = game.moves.split(" ");
const clocks = game.clocks || [];
const incrementCentiseconds = (game.clock?.increment || 0) * 100;
const fenAfterPly = replayFens(game, moves);

const sideOfPly = (ply) => (ply % 2 === 0 ? "white" : "black");
const moveLabel = (ply) => `${Math.floor(ply / 2) + 1}${sideOfPly(ply) === "white" ? "." : "..."} ${moves[ply]}`;
const linkAfterPly = (ply) => `https://lichess.org/${gameId}#${ply + 1}`;
const linkBeforePly = (ply) => linkAfterPly(ply - 1);
const sideWithMeMarked = (side) => `${side}${side === mySide ? "(나)" : ""}`;
const isSerious = (ply) => SERIOUS_JUDGMENTS.includes(analysis[ply]?.judgment?.name);
const positionBeforePly = (ply) => new Chess(fenAfterPly[ply]);
const centisecondsSpentOn = (ply) => clocks[ply - 2] - clocks[ply] + incrementCentiseconds;
const hasMateFor = (side, analysisEntry) =>
  analysisEntry?.mate != null && (analysisEntry.mate > 0) === (side === "white");
const mateIsOnBoardAround = (ply) => analysis[ply - 1]?.mate != null || analysis[ply]?.mate != null;

function describePlayer(side) {
  const player = players[side];
  const name = player.user?.name || (player.aiLevel ? "AI" : "?");
  return `${name} (${player.rating ?? "?"})`;
}

function printOverview() {
  const timeControl = game.clock ? ` ${game.clock.initial / 60}+${game.clock.increment}` : "";
  print("## 개요");
  print(`- 게임: https://lichess.org/${gameId}/${mySide}`);
  print(`- 백 ${describePlayer("white")} vs 흑 ${describePlayer("black")} / 관점: ${mySide}`);
  print(`- ${game.speed}${timeControl}, ${game.rated ? "rated" : "casual"}, 오프닝: ${game.opening?.name || "?"}`);
  print(`- 결과: ${game.winner ? `${game.winner} 승` : "무승부"} / 종료: ${game.status} / ${plyCount(moves.length)}`);
  if (game.division) {
    print(`- 국면 구분(ply): 중반 시작 ${game.division.middle ?? "-"}, 엔드게임 시작 ${game.division.end ?? "-"}`);
  }
}

function printAccuracy() {
  print("\n## 정확도");
  for (const side of [mySide, opponentSide]) {
    const summary = players[side].analysis || {};
    const byPhase = summary.phases ? `, 국면별 ${JSON.stringify(summary.phases)}` : "";
    print(`- ${sideWithMeMarked(side)}: 정확도 ${summary.accuracy ?? "?"}%, ACPL ${summary.acpl ?? "?"}, ` +
      `부정확 ${summary.inaccuracy ?? 0} / 실수 ${summary.mistake ?? 0} / 블런더 ${summary.blunder ?? 0}${byPhase}`);
  }
}

function printBoardFactLegend() {
  print("\n## '·' 줄 읽는 법 (보드에서 계산한 사실)");
  print("- 걸림 X(수 +N): 그 칸 하나에서 양쪽이 최선으로 교환하면 상대가 N점 이득(폰1 나이트·비숍3 룩5 퀸9). 새로/여전히/둔 뒤 걸림은 둔 쪽 기물, '안 잡은 걸린 기물'은 두기 전 잡을 수 있던 상대 기물");
  print("- 상대 응수 뒤: 둔 직후엔 변화가 없을 때만 한 수 더 본 결과. '어떻게 둬도 N점 손실'은 응수 뒤 둔 쪽의 모든 수를 둬 봐도 상대가 기물 이득을 보는 경우(반격·중간수는 계산 안 함)");
  print("- 기물 ±N: 둔 쪽 기준, 두기 전 대비 기물 점수 변화 (교환 도중·메이트 국면·변화 없음이면 생략)");
}

function changesOrNull(san, ply) {
  try {
    return changesCausedBy(san, positionBeforePly(ply));
  } catch {
    return null;
  }
}

function strongestReplyTo(ply) {
  const reply = analysis[ply + 1];
  const playedSan = moves[ply + 1];
  const betterSan = reply?.judgment ? splitLine(reply.variation)[0] : null;
  if (betterSan) return { san: betterSan, description: `상대 최선 응수 ${betterSan}(실제로는 ${playedSan})` };
  if (playedSan) return { san: playedSan, description: `상대 응수 ${playedSan}` };
  return null;
}

function describeDamageAfterReply(ply, moverColor) {
  const reply = strongestReplyTo(ply);
  if (!reply) return null;
  const changes = changesOrNull(reply.san, ply + 1);
  if (!changes) return null;
  if (changes.positionAfter.isCheckmate()) return `${reply.description}로 메이트`;

  const loss = unavoidableLoss(changes.positionAfter)?.loss ?? 0;
  const threatened = changes.newThreats.length
    ? ` (걸린 기물: ${changes.newThreats.map(describeHanging).join(", ")})`
    : "";
  const inescapablePins = changes.newPins.filter(
    (pin) => pin.piece.color === moverColor && !pin.pinnedCanCapturePinner,
  );
  const damage = [
    loss > 0 && `어떻게 둬도 최소 ${loss}점 손실${threatened}`,
    ...inescapablePins.map((pin) => `핀 ${describePinBriefly(pin)}`),
  ].filter(Boolean);
  return damage.length ? `${reply.description} 뒤 ${damage.join(", ")}` : null;
}

function describeImmediateChanges(changes, moverColor) {
  const pinsOnMover = changes.newPins.filter((pin) => pin.piece.color === moverColor);
  return [
    changes.newlyHanging.length && `새로 걸림 ${changes.newlyHanging.map(describeHanging).join(", ")}`,
    changes.stillHanging.length && `여전히 걸림 ${changes.stillHanging.map(describeHanging).join(", ")}`,
    changes.missedCaptures.length && `안 잡은 걸린 기물 ${changes.missedCaptures.map(describeHanging).join(", ")}`,
    ...pinsOnMover.map((pin) => `새로 핀 걸림 ${describePinBriefly(pin)}`),
  ].filter(Boolean);
}

function findingsAboutPlayedMove(changes, ply, moverColor) {
  const immediate = describeImmediateChanges(changes, moverColor);
  if (immediate.length) return immediate;
  const afterReply = describeDamageAfterReply(ply, moverColor);
  return afterReply ? [afterReply] : [];
}

function pliesOfActualLineToJudge(ply) {
  let plies = 1;
  const gameContinues = () => ply + plies < moves.length;
  const nextMoveIsAnotherSeriousError = () => isSerious(ply + plies);
  const exchangeIsUnsettled = () => isCapture(moves[ply + plies - 1]);
  const mayExtend = () =>
    plies < ACTUAL_LINE_PLIES ||
    (plies < ACTUAL_LINE_PLIES + EXTRA_PLIES_TO_SETTLE_EXCHANGE && exchangeIsUnsettled());
  while (gameContinues() && !nextMoveIsAnotherSeriousError() && mayExtend()) plies++;
  return plies;
}

function materialChangeInActualLine(ply, moverColor) {
  const plies = pliesOfActualLineToJudge(ply);
  const onlyTheMoveItself = plies < 2;
  const endsMidExchange = isCapture(moves[ply + plies - 1]);
  if (onlyTheMoveItself || endsMidExchange) return null;
  const before = materialBalance(positionBeforePly(ply), moverColor);
  const after = materialBalance(positionBeforePly(ply + plies), moverColor);
  return { plies, change: after - before };
}

function outcomeOfRecommendedLine(line, ply, moverColor) {
  try {
    const firstMoveChanges = changesCausedBy(line[0], positionBeforePly(ply));
    const endPosition = positionBeforePly(ply);
    for (const san of line) endPosition.move(san);
    const materialChange =
      materialBalance(endPosition, moverColor) - materialBalance(positionBeforePly(ply), moverColor);
    return { firstMoveChanges, materialChange };
  } catch {
    return null;
  }
}

function boardFactLines(ply, line) {
  if (!fenAfterPly) return [];
  const moverColor = sideOfPly(ply)[0];
  const playedChanges = changesOrNull(moves[ply], ply);
  const recommended = outcomeOfRecommendedLine(line, ply, moverColor);
  const actual = materialChangeInActualLine(ply, moverColor);

  const anyMaterialChange = (actual?.change ?? 0) !== 0 || (recommended?.materialChange ?? 0) !== 0;
  const materialIsInformative = !mateIsOnBoardAround(ply) && anyMaterialChange;
  const playedFindings = playedChanges ? findingsAboutPlayedMove(playedChanges, ply, moverColor) : [];
  const hangingAfterRecommended = recommended
    ? [...recommended.firstMoveChanges.newlyHanging, ...recommended.firstMoveChanges.stillHanging]
    : [];

  const nothingToReport =
    playedChanges && recommended && !playedFindings.length && !hangingAfterRecommended.length && !materialIsInformative;
  if (nothingToReport) return [`  · 둔 수·추천 수 모두 ${NO_BOARD_CHANGE}`];

  const lines = [];
  if (playedChanges) {
    const parts = playedFindings.length ? playedFindings : [NO_BOARD_CHANGE];
    if (materialIsInformative && actual) parts.push(`실제 진행 ${plyCount(actual.plies)} 뒤 기물 ${signed(actual.change)}`);
    lines.push(`  · 둔 수 ${moves[ply]}: ${parts.join(" / ")}`);
  }
  if (recommended) {
    const parts = [
      hangingAfterRecommended.length
        ? `둔 뒤 걸림 ${hangingAfterRecommended.map(describeHanging).join(", ")}`
        : "둔 뒤 걸린 기물 없음",
    ];
    if (materialIsInformative) {
      const caveat = isCapture(line.at(-1)) ? "(잡기로 끝나 교환 도중일 수 있음)" : "";
      parts.push(`추천 수순 끝(${plyCount(line.length)}) 기물 ${signed(recommended.materialChange)}${caveat}`);
    }
    lines.push(`  · 추천 수 ${line[0]}: ${parts.join(" / ")}`);
  }
  return lines;
}

function describeClockAfter(ply) {
  if (clocks[ply] == null) return "";
  const hasPreviousClock = ply >= 2;
  const spent = hasPreviousClock ? `(${Math.round(centisecondsSpentOn(ply) / 100)}초 사용)` : "";
  return `, 시계 ${formatClock(clocks[ply])}${spent}`;
}

function describeJudgedMove(ply, line) {
  const entry = analysis[ply];
  const shownLine = line.slice(0, RECOMMENDED_PLIES_SHOWN).join(" ");
  const truncated = line.length > RECOMMENDED_PLIES_SHOWN ? " …" : "";
  return `- ${moveLabel(ply)} [${entry.judgment.name}] ${formatEval(analysis[ply - 1])} → ${formatEval(entry)}` +
    `${describeClockAfter(ply)}, 추천 수순: ${shownLine}${truncated} ${linkAfterPly(ply)}`;
}

function printJudgedMoves(side, title) {
  const detailEveryJudgment = side === mySide;
  const rows = [];
  const briefInaccuracies = [];
  analysis.forEach((entry, ply) => {
    if (sideOfPly(ply) !== side || !entry.judgment) return;
    if (!detailEveryJudgment && !isSerious(ply)) {
      briefInaccuracies.push(moveLabel(ply));
      return;
    }
    const line = splitLine(entry.variation);
    rows.push(describeJudgedMove(ply, line), ...boardFactLines(ply, line));
  });
  if (briefInaccuracies.length) {
    rows.push(`- 부정확 ${briefInaccuracies.length}개(상세 생략): ${briefInaccuracies.join(", ")}`);
  }
  print(`\n## ${title} (${side}; 평가는 백 기준이며 +면 백 유리, 두기 전 → 둔 뒤. 시계는 둔 뒤 남은 시간)`);
  print(rows.join("\n") || "- 없음");
}

function missedMateAt(ply) {
  const side = sideOfPly(ply);
  const before = analysis[ply - 1];
  const after = analysis[ply];
  if (!hasMateFor(side, before)) return null;
  const distance = Math.abs(before.mate);
  const deliveredMate = moves[ply].endsWith("#");
  const tooDeepToExpect = distance > MISSED_MATE_MAX_DISTANCE;
  const stillMatingJustSlower = hasMateFor(side, after) && distance > 1;
  if (deliveredMate || tooDeepToExpect || stillMatingJustSlower) return null;
  const matingMoves = fenAfterPly ? findMatesInOne(positionBeforePly(ply)) : [];
  const answer = matingMoves.length ? ` / 메이트 수: ${matingMoves.join(", ")}` : "";
  return `- [${sideWithMeMarked(side)}] ${moveLabel(ply)}: 직전 #${distance} 가능 → 둔 뒤 ${formatEval(after)} ${linkBeforePly(ply)}${answer}`;
}

function printMissedMates() {
  const missedMates = analysis.map((_, ply) => (ply === 0 ? null : missedMateAt(ply))).filter(Boolean);
  print("\n## 놓친 메이트 (lichess가 판정하지 않는 항목. '메이트 수'는 확인용이며 리뷰에는 링크만 쓴다)");
  print(missedMates.join("\n") || "- 없음");
}

function printTimeUsage() {
  if (!clocks.length) return;
  print("\n## 시간 사용");
  for (const side of [mySide, opponentSide]) {
    const clockPlies = [...clocks.keys()].filter((ply) => sideOfPly(ply) === side);
    const pliesWithMoveAndPreviousClock = clockPlies.slice(1).filter((ply) => ply < moves.length);
    const longestThinks = pliesWithMoveAndPreviousClock
      .map((ply) => ({ ply, centiseconds: centisecondsSpentOn(ply) }))
      .sort((a, b) => b.centiseconds - a.centiseconds)
      .slice(0, LONGEST_THINKS_SHOWN)
      .map(({ ply, centiseconds }) => `${moveLabel(ply)} (${Math.round(centiseconds / 100)}초)`);
    const finalClock = clocks[clockPlies.at(-1)];
    print(`- ${side}: 마지막 남은 시간 ${finalClock != null ? formatClock(finalClock) : "?"}, ` +
      `오래 생각한 수: ${longestThinks.join(", ")}`);
  }
}

function annotatedMoveText() {
  return moves
    .map((san, ply) => {
      const moveNumber = sideOfPly(ply) === "white" ? `${ply / 2 + 1}. ` : "";
      return `${moveNumber}${san}${JUDGMENT_MARK[analysis[ply]?.judgment?.name] || ""}`;
    })
    .join(" ");
}

function evalSamples() {
  const samples = [];
  for (let ply = EVAL_SAMPLE_INTERVAL_PLIES - 1; ply < analysis.length; ply += EVAL_SAMPLE_INTERVAL_PLIES) {
    samples.push(`${(ply + 1) / 2}수 ${formatEval(analysis[ply])}`);
  }
  const lastPlyWasSampled = analysis.length % EVAL_SAMPLE_INTERVAL_PLIES === 0;
  if (!lastPlyWasSampled) samples.push(`끝 ${formatEval(analysis.at(-1))}`);
  return samples;
}

function kingMovesOf(side) {
  const labels = moves.flatMap((san, ply) => (sideOfPly(ply) === side && isKingMove(san) ? [moveLabel(ply)] : []));
  return labels.join(", ") || "없음";
}

function printMovesAndEvalTrend() {
  print("\n## 기보와 평가 흐름 (?! 부정확, ? 실수, ?? 블런더)");
  print(`- 기보: ${annotatedMoveText()}`);
  print(`- 킹 이동(캐슬링 포함): 백 ${kingMovesOf("white")} / 흑 ${kingMovesOf("black")}`);
  print(`- 평가 흐름(백 기준, 흑이 그 수를 둔 뒤): ${evalSamples().join(" / ")}`);
}

printOverview();
printAccuracy();
if (fenAfterPly) printBoardFactLegend();
printJudgedMoves(mySide, "내 판정된 수");
printJudgedMoves(opponentSide, "상대 판정된 수");
printMissedMates();
printTimeUsage();
printMovesAndEvalTrend();
