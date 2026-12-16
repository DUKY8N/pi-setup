import test from "node:test";
import assert from "node:assert/strict";
import { Chess, findHangingPieces, findPins, findMatesInOne, changesCausedBy, unavoidableLoss, materialBalance } from "./position.mjs";
import { pieceLabel } from "./describe.mjs";

const labelsOf = (pieces) => pieces.map(pieceLabel).sort();
const hangingWithGains = (fen) =>
  findHangingPieces(new Chess(fen)).map((hanging) => `${pieceLabel(hanging)}+${hanging.gain}`).sort();
const summarizePin = (pin) =>
  [pieceLabel(pin.piece), pieceLabel(pin.pinner), pieceLabel(pin.shielded), pin.absolute, pin.pinnedCanCapturePinner];

const ROOK_ATTACKS_UNDEFENDED_KNIGHT = "4k3/8/8/4n3/8/8/4R3/4K3";
const REAL_GAME_AFTER_BISHOP_TAKES_H6 = "r2q1rk1/1p2nppb/p1nbp2B/3p3P/B2P2P1/2N2N2/PPP1QP2/R3K2R b KQ - 0 14";
const REAL_GAME_CHECK_BLOCKABLE_WITHOUT_LOSS = "rnb1k1nr/pp3pp1/4p2p/8/1bpPqB2/P1N2N2/1PP2PPP/R2QKB1R w KQkq - 1 9";
const KNIGHT_CHECK_FORKS_KING_AND_ROOK = "r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1";

test("방어 없는 기물은 걸림", () => {
  const [hanging, ...others] = findHangingPieces(new Chess(`${ROOK_ATTACKS_UNDEFENDED_KNIGHT} w - - 0 1`));
  assert.equal(others.length, 0);
  assert.deepEqual(
    [pieceLabel(hanging), hanging.gain, hanging.captureSan, hanging.capturableNow],
    ["Ne5", 3, "Rxe5+", true],
  );
});

test("차례가 아닌 쪽이 잡을 수 있는 기물은 지금 잡을 수 없는 것으로 표시", () => {
  const [hanging] = findHangingPieces(new Chess(`${ROOK_ATTACKS_UNDEFENDED_KNIGHT} b - - 0 1`));
  assert.deepEqual([pieceLabel(hanging), hanging.capturableNow], ["Ne5", false]);
});

test("더 싼 기물이 방어하면 안전", () => {
  assert.deepEqual(hangingWithGains("4k3/8/3p4/4n3/8/8/4R3/4K3 w - - 0 1"), []);
});

test("더 싼 기물이 공격하면 방어돼 있어도 걸림", () => {
  assert.deepEqual(hangingWithGains("6k1/5n2/8/4n3/3P4/8/8/6K1 w - - 0 1"), ["Ne5+2"]);
});

test("절대 핀에 걸린 방어자는 방어하지 못함", () => {
  assert.ok(hangingWithGains("3k4/8/3p4/4n3/8/8/4R3/3RK3 w - - 0 1").includes("Ne5+3"));
});

test("겹친 룩 두 개여도 폰이 방어한 나이트는 안전", () => {
  assert.deepEqual(hangingWithGains("6k1/2p5/3n4/8/8/8/3R4/3R2K1 w - - 0 1"), []);
});

test("겹친 룩이 받쳐 주는 룩은 안전, 방어 없는 상대 룩만 걸림", () => {
  assert.deepEqual(hangingWithGains("3r2k1/8/8/8/8/8/3R4/3R2K1 w - - 0 1"), ["Rd8+5"]);
});

test("킹은 방어된 기물을 잡지 못함", () => {
  assert.deepEqual(hangingWithGains("8/8/8/8/8/4k3/4P3/3BK3 b - - 0 1"), []);
  assert.deepEqual(hangingWithGains("8/8/8/8/8/4k3/4P3/7K b - - 0 1"), ["Pe2+1"]);
});

test("체크 중: 체크를 어떻게 피해도 걸리는 기물만 걸림 (나이트 포크)", () => {
  assert.deepEqual(hangingWithGains(KNIGHT_CHECK_FORKS_KING_AND_ROOK), ["Ra8+5"]);
});

test("체크 중: 체크를 막으며 피할 수 있거나 방어된 기물은 걸린 것이 아님 (실전 pu65KxHq 8... Qe4+ 직후)", () => {
  assert.deepEqual(hangingWithGains(REAL_GAME_CHECK_BLOCKABLE_WITHOUT_LOSS), []);
});

test("피할 수 없는 손실: 체크 포크", () => {
  assert.equal(unavoidableLoss(new Chess(KNIGHT_CHECK_FORKS_KING_AND_ROOK)).loss, 5);
});

test("피할 수 없는 손실: 룩 두 개를 동시에 공격하면 교환 손해 2점", () => {
  assert.equal(unavoidableLoss(new Chess("6k1/p3p3/8/8/8/8/2n3PP/R3R1K1 w - - 0 1")).loss, 2);
});

test("피할 수 없는 손실 아님: 체크로 한 수를 벌어 두 룩을 모두 피함", () => {
  assert.ok(unavoidableLoss(new Chess("6k1/8/8/8/8/8/2n3PP/R3R1K1 w - - 0 1")).loss <= 0);
});

test("피할 수 없는 손실 아님: 위협이 하나뿐", () => {
  assert.ok(unavoidableLoss(new Chess("6k1/8/8/8/8/1n6/8/R5K1 w - - 0 1")).loss <= 0);
});

test("절대 핀", () => {
  const pins = findPins(new Chess("rnbqk2r/pppp1ppp/5n2/4p3/1b2P3/2NP4/PPP2PPP/R1BQKBNR w KQkq - 0 1"));
  assert.equal(pins.length, 1);
  assert.deepEqual(summarizePin(pins[0]), ["Nc3", "Bb4", "Ke1", true, false]);
});

test("상대 핀: 핀 건 기물을 잡을 수 있는 경우 (실전 yWoMovnM 14. Bxh6 직후)", () => {
  const [pin] = findPins(new Chess(REAL_GAME_AFTER_BISHOP_TAKES_H6));
  assert.deepEqual(summarizePin(pin), ["Pg7", "Bh6", "Rf8", false, true]);
  assert.deepEqual(hangingWithGains(REAL_GAME_AFTER_BISHOP_TAKES_H6), ["Bh6+3"]);
});

test("수의 변화: 새로 걸린 기물", () => {
  const changes = changesCausedBy("Rb5", new Chess("4k3/8/2p5/8/8/8/8/1R2K3 w - - 0 1"));
  assert.deepEqual(labelsOf(changes.newlyHanging), ["Rb5"]);
  assert.equal(changes.newlyHanging[0].captureSan, "cxb5");
  assert.deepEqual(labelsOf(changes.stillHanging), []);
});

test("수의 변화: 잡고 되잡히는 교환은 순손실일 때만 걸림", () => {
  const losingCapture = changesCausedBy("Rxb5", new Chess("4k3/8/2p5/1n6/8/8/8/1R2K3 w - - 0 1"));
  assert.deepEqual(
    losingCapture.newlyHanging.map((hanging) => [pieceLabel(hanging), hanging.gain, hanging.gainedByMove, hanging.netGain]),
    [["Rb5", 5, 3, 2]],
  );
  const evenTrade = changesCausedBy("Bxb5", new Chess("4k3/8/2p5/1n6/B7/8/8/4K3 w - - 0 1"));
  assert.deepEqual(labelsOf([...evenTrade.newlyHanging, ...evenTrade.stillHanging]), []);
});

test("수의 변화: 승진하며 잡은 퀸이 되잡혀도 이득이면 걸린 게 아님", () => {
  const changes = changesCausedBy("gxf8=Q+", new Chess("5rk1/6P1/8/8/8/8/8/4K3 w - - 0 1"));
  assert.deepEqual(labelsOf([...changes.newlyHanging, ...changes.stillHanging]), []);
});

test("수의 변화: 놓친 잡기", () => {
  const position = () => new Chess(`${ROOK_ATTACKS_UNDEFENDED_KNIGHT} w - - 0 1`);
  assert.deepEqual(labelsOf(changesCausedBy("Kd1", position()).missedCaptures), ["Ne5"]);
  assert.deepEqual(labelsOf(changesCausedBy("Rxe5+", position()).missedCaptures), []);
});

test("수의 변화: 여전히 걸린 기물과 피한 기물", () => {
  const position = () => new Chess("6k1/8/8/4n3/8/8/4R3/4K3 b - - 0 1");
  const knightLeftHanging = changesCausedBy("Kh8", position());
  assert.deepEqual([labelsOf(knightLeftHanging.stillHanging), labelsOf(knightLeftHanging.newlyHanging)], [["Ne5"], []]);
  const knightMovedAway = changesCausedBy("Nc6", position());
  assert.deepEqual([labelsOf(knightMovedAway.stillHanging), labelsOf(knightMovedAway.newlyHanging)], [[], []]);
});

test("수의 변화: 새 위협과 새 핀", () => {
  const changes = changesCausedBy("Re1", new Chess("4k3/8/8/4n3/8/8/8/3R2K1 w - - 0 1"));
  assert.deepEqual(labelsOf(changes.newThreats), ["Ne5"]);
  assert.deepEqual(changes.newPins.map((pin) => pieceLabel(pin.piece)), ["Ne5"]);
});

test("1수 메이트 (실전 yWoMovnM 27. Qxf4 직후, 14. Bxh6 직후엔 없음)", () => {
  assert.deepEqual(findMatesInOne(new Chess("r6k/1p3pRb/p4q1P/3r4/B2n1Q2/1P6/P4P2/R1K5 b - - 0 27")), ["Ne2#"]);
  assert.deepEqual(findMatesInOne(new Chess(REAL_GAME_AFTER_BISHOP_TAKES_H6)), []);
});

test("기물 점수 차이", () => {
  const chess = new Chess(`${ROOK_ATTACKS_UNDEFENDED_KNIGHT} w - - 0 1`);
  assert.equal(materialBalance(chess, "w"), 2);
  assert.equal(materialBalance(chess, "b"), -2);
});
