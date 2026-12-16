export const SIDE_NAME = { w: "백", b: "흑" };

export const pieceLabel = (piece) => `${piece.type === "p" ? "P" : piece.type.toUpperCase()}${piece.square}`;

export const sidedPieceLabel = (piece) => `${SIDE_NAME[piece.color]} ${pieceLabel(piece)}`;

export function describeHanging(hanging) {
  const afterDeductingMoveGain = hanging.netGain == null
    ? ""
    : `, 이 수로 얻은 ${hanging.gainedByMove}점을 빼면 +${hanging.netGain}`;
  return `${sidedPieceLabel(hanging)}(${hanging.captureSan} +${hanging.gain}${afterDeductingMoveGain})`;
}

export function describePinBriefly(pin) {
  const kind = pin.absolute ? "절대 핀" : `뒤에 ${pieceLabel(pin.shielded)}`;
  const escape = pin.pinnedCanCapturePinner ? `, ${pieceLabel(pin.pinner)}를 잡을 수 있음` : "";
  return `${sidedPieceLabel(pin.piece)}←${pieceLabel(pin.pinner)}(${kind}${escape})`;
}
