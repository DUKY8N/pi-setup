#!/usr/bin/env node
import { exitWithMessage, parseGameLink, fetchGame, hasStandardRules } from "./lichess.mjs";
import { Chess, opponentOf, piecesOn, findPins, findHangingPieces, findMatesInOne, changesCausedBy } from "./position.mjs";
import { SIDE_NAME, pieceLabel, sidedPieceLabel, describeHanging, describePinBriefly } from "./describe.mjs";

const USAGE = "사용법: board.mjs <링크#ply> [가정 수...]";
const LINK_FORMAT = "https://lichess.org/[game/]<게임ID>[/white|/black][#ply]";
const MOVES_ONLY_QUERY = "evals=false&clocks=false";

const print = (text = "") => console.log(text);

function readArguments() {
  const [link, ...hypotheticalMoves] = process.argv.slice(2);
  if (!link) exitWithMessage(USAGE);
  const parsed = parseGameLink(link);
  if (!parsed) exitWithMessage(`허용되지 않는 링크: ${link}\n형식: ${LINK_FORMAT}`);
  return { gameId: parsed.gameId, requestedPly: parsed.ply, hypotheticalMoves };
}

function replayGameMoves(game, gameMoves) {
  const chess = new Chess(game.initialFen || undefined);
  let fenBeforeLastMove = null;
  for (const san of gameMoves) {
    fenBeforeLastMove = chess.fen();
    chess.move(san);
  }
  return { chess, fenBeforeLastMove };
}

function reachPosition(game, gameMoves, hypotheticalMoves) {
  let chess, fenBeforeLastMove;
  try {
    ({ chess, fenBeforeLastMove } = replayGameMoves(game, gameMoves));
  } catch (error) {
    exitWithMessage(`국면 재현 실패: ${error.message}`);
  }
  for (const san of hypotheticalMoves) {
    fenBeforeLastMove = chess.fen();
    try {
      chess.move(san);
    } catch {
      exitWithMessage(`둘 수 없는 수: ${san} (이 국면의 합법 수: ${chess.moves().join(" ")})`);
    }
  }
  return { chess, fenBeforeLastMove };
}

function describeLastGameMove(ply, gameMoves) {
  if (!ply) return " (시작)";
  const moveNumber = Math.ceil(ply / 2);
  const whiteMoved = ply % 2 === 1;
  return ` (마지막 수 ${moveNumber}${whiteMoved ? "." : "..."} ${gameMoves[ply - 1]})`;
}

function printPositionHeader(chess, ply, gameMoves, hypotheticalMoves) {
  const fen = chess.fen();
  const hypothetical = hypotheticalMoves.length
    ? ` + 가정 수순 ${hypotheticalMoves.join(" ")} (실제 게임에 없는 국면)`
    : "";
  print(`FEN: ${fen}`);
  print(`국면: ply ${ply}${describeLastGameMove(ply, gameMoves)}${hypothetical}, 차례: ${SIDE_NAME[chess.turn()]}`);
  print(`분석 보드: https://lichess.org/analysis/${fen.replaceAll(" ", "_")}`);
}

function printCheck(chess) {
  if (!chess.inCheck()) return;
  const checkedSide = chess.turn();
  const king = piecesOn(chess).find((piece) => piece.type === "k" && piece.color === checkedSide);
  const checkers = chess.attackers(king.square, opponentOf(checkedSide)).map((square) => labelAt(square, chess));
  print(`체크: ${SIDE_NAME[checkedSide]} 킹 ← ${checkers.join(", ")}`);
}

const labelAt = (square, chess) => pieceLabel({ ...chess.get(square), square });

function describePinFully(pin, chess) {
  const { piece, shielded, pinner } = pin;
  let description = `${sidedPieceLabel(piece)} ← ${pieceLabel(pinner)}, 뒤에 ${pieceLabel(shielded)}`;
  if (pin.absolute) {
    const pinnedSideToMove = piece.color === chess.turn();
    const legalMoves = pinnedSideToMove ? `, 합법 수: ${chess.moves({ square: piece.square }).join(" ") || "없음"}` : "";
    description += ` (절대 핀: 핀 라인 밖으로 이동 불가${legalMoves})`;
  } else {
    description += ` (상대 핀: 움직이면 ${pieceLabel(shielded)}가 공격받음)`;
  }
  if (pin.pinnedCanCapturePinner) {
    description += ` — ${pieceLabel(piece)}가 ${pieceLabel(pinner)}를 잡으면 핀이 풀림`;
  }
  return description;
}

function printPins(pins, chess) {
  print("\n핀:");
  for (const pin of pins) print(`- ${describePinFully(pin, chess)}`);
  if (!pins.length) print("- 없음");
}

function attackersIncludingBatteries(square, side, chess) {
  const board = new Chess(chess.fen());
  const attackers = [];
  for (let behind = false; ; behind = true) {
    const revealed = board.attackers(square, side).filter((from) => !attackers.some((known) => known.square === from));
    if (!revealed.length) return attackers;
    for (const from of revealed) {
      attackers.push({ square: from, behind });
      const kingStaysOnBoard = board.get(from).type === "k";
      if (!kingStaysOnBoard) board.remove(from);
    }
  }
}

function printHangingPieces(hangingPieces, pins, chess) {
  const absolutelyPinnedSquares = new Set(pins.filter((pin) => pin.absolute).map((pin) => pin.piece.square));
  const describeAttackers = (square, side) =>
    attackersIncludingBatteries(square, side, chess)
      .map((attacker) =>
        labelAt(attacker.square, chess) +
        (attacker.behind ? "(뒤)" : "") +
        (absolutelyPinnedSquares.has(attacker.square) ? "(핀)" : ""))
      .join(", ");

  print("\n걸린 기물 (괄호: 첫 잡는 수와 그 칸 하나의 교환에서 잡는 쪽이 얻는 기물 이득. (뒤)=뒤에서 받침, (핀)=절대 핀):");
  for (const hanging of hangingPieces) {
    const when = hanging.capturableNow ? "지금 잡을 수 있음" : "상대 차례가 오면 잡힘";
    const attack = describeAttackers(hanging.square, opponentOf(hanging.color));
    const defense = describeAttackers(hanging.square, hanging.color) || "없음";
    print(`- ${describeHanging(hanging)} ${when} — 공격: ${attack} / 방어: ${defense}`);
  }
  if (!hangingPieces.length) print("- 없음");
}

function printAttackedButSafePieces(hangingPieces, chess) {
  const isHanging = (piece) => hangingPieces.some((hanging) => hanging.square === piece.square);
  const attackedButSafe = piecesOn(chess)
    .filter((piece) => piece.type !== "k" && !isHanging(piece))
    .map((piece) => ({ piece, attackerSquares: chess.attackers(piece.square, opponentOf(piece.color)) }))
    .filter(({ attackerSquares }) => attackerSquares.length)
    .map(({ piece, attackerSquares }) =>
      `${sidedPieceLabel(piece)}←${attackerSquares.map((square) => labelAt(square, chess)).join("·")}`);
  print(`\n공격받지만 교환상 안전: ${attackedButSafe.join(", ") || "없음"}`);
}

function printChangesCausedByLastMove(lastSan, fenBeforeLastMove) {
  const changes = changesCausedBy(lastSan, new Chess(fenBeforeLastMove));
  const mover = SIDE_NAME[changes.move.color];
  const nonEmptyRows = [
    [`새로 걸린 ${mover} 기물`, changes.newlyHanging.map(describeHanging)],
    [`두기 전부터 걸려 있고 여전히 걸린 ${mover} 기물`, changes.stillHanging.map(describeHanging)],
    [`두기 전 잡을 수 있던 걸린 기물(안 잡음)`, changes.missedCaptures.map(describeHanging)],
    [`새 위협(새로 걸린 상대 기물)`, changes.newThreats.map(describeHanging)],
    [`새 핀`, changes.newPins.map(describePinBriefly)],
  ].filter(([, items]) => items.length);

  print(`\n마지막 수 ${lastSan}(${mover})로 생긴 변화:`);
  for (const [title, items] of nonEmptyRows) print(`- ${title}: ${items.join(", ")}`);
  if (!nonEmptyRows.length) print("- 걸린 기물·핀 변화 없음");
}

const { gameId, requestedPly, hypotheticalMoves } = readArguments();
const game = await fetchGame(gameId, MOVES_ONLY_QUERY);
const allGameMoves = game.moves ? game.moves.split(" ") : [];
const ply = requestedPly ?? allGameMoves.length;
if (ply > allGameMoves.length) exitWithMessage(`ply ${ply}가 게임 길이(${allGameMoves.length})를 넘음`);
if (!hasStandardRules(game)) exitWithMessage(`지원하지 않는 변형: ${game.variant} (standard만 지원)`);

const gameMoves = allGameMoves.slice(0, ply);
const { chess, fenBeforeLastMove } = reachPosition(game, gameMoves, hypotheticalMoves);

printPositionHeader(chess, ply, gameMoves, hypotheticalMoves);
printCheck(chess);
if (chess.isGameOver()) {
  print(`종료 국면: ${chess.isCheckmate() ? "체크메이트" : "무승부"}`);
  process.exit(0);
}

print(`1수 메이트(${SIDE_NAME[chess.turn()]} 차례): ${findMatesInOne(chess).join(", ") || "없음"}`);

const pins = findPins(chess);
const hangingPieces = findHangingPieces(chess);
printPins(pins, chess);
printHangingPieces(hangingPieces, pins, chess);
printAttackedButSafePieces(hangingPieces, chess);
if (fenBeforeLastMove) {
  const lastSan = hypotheticalMoves.at(-1) ?? gameMoves.at(-1);
  printChangesCausedByLastMove(lastSan, fenBeforeLastMove);
}
