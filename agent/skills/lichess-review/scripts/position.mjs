import { Chess } from "./vendor/chess.mjs";
export { Chess };

export const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NO_EN_PASSANT = "-";

export const opponentOf = (side) => (side === "w" ? "b" : "w");
export const piecesOn = (chess) => chess.board().flat().filter(Boolean);

const isKing = (piece) => piece.type === "k";
const copyOf = (chess) => new Chess(chess.fen(), { skipValidation: true });
const play = (chess, move) => chess.move({ from: move.from, to: move.to, promotion: move.promotion });

function valueGainedBy(move) {
  const captured = move.captured ? PIECE_VALUE[move.captured] : 0;
  const promoted = move.promotion ? PIECE_VALUE[move.promotion] - PIECE_VALUE.p : 0;
  return captured + promoted;
}

export function materialBalance(chess, side) {
  let balance = 0;
  for (const piece of piecesOn(chess)) {
    if (isKing(piece)) continue;
    balance += piece.color === side ? PIECE_VALUE[piece.type] : -PIECE_VALUE[piece.type];
  }
  return balance;
}

export const findMatesInOne = (chess) => chess.moves().filter((san) => san.endsWith("#"));

export function findPins(chess) {
  const pieces = piecesOn(chess);
  return pieces.filter((piece) => !isKing(piece)).flatMap((piece) => pinsOn(piece, chess, pieces));
}

function pinsOn(piece, chess, pieces) {
  const attackingSide = opponentOf(piece.color);
  const boardWithoutPiece = copyOf(chess);
  boardWithoutPiece.remove(piece.square);
  const moreValuableAllies = pieces.filter(
    (ally) => ally.color === piece.color && PIECE_VALUE[ally.type] > PIECE_VALUE[piece.type],
  );

  const pins = [];
  for (const shielded of moreValuableAllies) {
    const alreadyAttacking = chess.attackers(shielded.square, attackingSide);
    for (const square of boardWithoutPiece.attackers(shielded.square, attackingSide)) {
      if (alreadyAttacking.includes(square)) continue;
      const pinner = { ...chess.get(square), square };
      const absolute = isKing(shielded);
      const pinnerWouldWinMaterial = PIECE_VALUE[shielded.type] > PIECE_VALUE[pinner.type];
      if (!absolute && !pinnerWouldWinMaterial) continue;
      const pinnedCanCapturePinner = chess.attackers(square, piece.color).includes(piece.square);
      pins.push({ piece, shielded, pinner, absolute, pinnedCanCapturePinner });
    }
  }
  return pins;
}

function startsExchangeOn(square, move) {
  const promotesToQueenOrNot = !move.promotion || move.promotion === "q";
  return move.to === square && move.captured && move.captured !== "k" && promotesToQueenOrNot;
}

function bestExchangeOn(square, chess) {
  let best = null;
  for (const attackerSquare of chess.attackers(square, chess.turn())) {
    for (const move of chess.moves({ square: attackerSquare, verbose: true })) {
      if (!startsExchangeOn(square, move)) continue;
      play(chess, move);
      const recapture = bestExchangeOn(square, chess);
      chess.undo();
      const gain = valueGainedBy(move) - Math.max(0, recapture?.gain ?? 0);
      if (!best || gain > best.gain) best = { gain, captureSan: move.san };
    }
  }
  return best;
}

function profitableCapturesBySquare(chess, capturableNow) {
  const captures = new Map();
  for (const piece of piecesOn(chess)) {
    if (isKing(piece) || piece.color === chess.turn()) continue;
    const exchange = bestExchangeOn(piece.square, chess);
    if (exchange?.gain > 0) captures.set(piece.square, { ...piece, ...exchange, capturableNow });
  }
  return captures;
}

function withTurnPassed(chess) {
  const [placement, turn, castling, , ...counters] = chess.fen().split(" ");
  const fen = [placement, opponentOf(turn), castling, NO_EN_PASSANT, ...counters].join(" ");
  return new Chess(fen, { skipValidation: true });
}

function commonCapturesWithSmallerGain(captures, otherCaptures) {
  const common = new Map();
  for (const [square, capture] of captures) {
    const other = otherCaptures.get(square);
    if (other) common.set(square, other.gain < capture.gain ? other : capture);
  }
  return common;
}

function capturesNoCheckEvasionPrevents(chessInCheck) {
  let unpreventable = null;
  for (const evasion of chessInCheck.moves({ verbose: true })) {
    play(chessInCheck, evasion);
    const afterEvasion = profitableCapturesBySquare(chessInCheck, false);
    chessInCheck.undo();
    unpreventable = unpreventable ? commonCapturesWithSmallerGain(unpreventable, afterEvasion) : afterEvasion;
    if (!unpreventable.size) break;
  }
  return unpreventable ?? new Map();
}

export function findHangingPieces(chess) {
  const ofSideNotToMove = profitableCapturesBySquare(chess, true);
  const ofSideToMove = chess.inCheck()
    ? capturesNoCheckEvasionPrevents(chess)
    : profitableCapturesBySquare(withTurnPassed(chess), false);
  return [...ofSideNotToMove.values(), ...ofSideToMove.values()];
}

export function unavoidableLoss(chess) {
  let leastBad = null;
  for (const move of chess.moves({ verbose: true })) {
    play(chess, move);
    const opponentGains = [...profitableCapturesBySquare(chess, true).values()].map((capture) => capture.gain);
    chess.undo();
    const loss = Math.max(0, ...opponentGains) - valueGainedBy(move);
    if (!leastBad || loss < leastBad.loss) leastBad = { loss, san: move.san };
    if (leastBad.loss <= 0) break;
  }
  return leastBad;
}

function deductGainOfArrivingMove(hanging, move) {
  const gainedByMove = valueGainedBy(move);
  const arrivedByThisMove = hanging.square === move.to;
  if (!gainedByMove || !arrivedByThisMove) return hanging;
  return { ...hanging, gainedByMove, netGain: hanging.gain - gainedByMove };
}

const stillLosesMaterial = (hanging) => hanging.netGain == null || hanging.netGain > 0;

export function changesCausedBy(san, positionBefore) {
  const mover = positionBefore.turn();
  const positionAfter = copyOf(positionBefore);
  const move = positionAfter.move(san);

  const squareAfterMove = (square) => (square === move.from ? move.to : square);
  const identity = (piece) => piece.color + piece.square;
  const identityAfterMove = (piece) => piece.color + squareAfterMove(piece.square);
  const belongsToMover = (piece) => piece.color === mover;
  const wasJustCaptured = (piece) => move.captured && move.to === piece.square;

  const hangingBefore = findHangingPieces(positionBefore);
  const hangingAfter = findHangingPieces(positionAfter);
  const wasHanging = new Set(hangingBefore.map(identityAfterMove));
  const wasPinned = new Set(findPins(positionBefore).map((pin) => identityAfterMove(pin.piece)));
  const moverHangingAfter = hangingAfter
    .filter(belongsToMover)
    .map((hanging) => deductGainOfArrivingMove(hanging, move))
    .filter(stillLosesMaterial);

  return {
    move,
    positionAfter,
    newlyHanging: moverHangingAfter.filter((hanging) => !wasHanging.has(identity(hanging))),
    stillHanging: moverHangingAfter.filter((hanging) => wasHanging.has(identity(hanging))),
    missedCaptures: hangingBefore.filter((hanging) => !belongsToMover(hanging) && !wasJustCaptured(hanging)),
    newThreats: hangingAfter.filter((hanging) => !belongsToMover(hanging) && !wasHanging.has(identity(hanging))),
    newPins: findPins(positionAfter).filter((pin) => !wasPinned.has(identity(pin.piece))),
  };
}
