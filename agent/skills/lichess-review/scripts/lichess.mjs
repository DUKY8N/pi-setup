const GAME_LINK = /^https:\/\/lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(white|black))?(?:#(\d+))?$/;
const REQUEST_TIMEOUT_MS = 20_000;
const VARIANTS_WITH_STANDARD_RULES = ["standard", "fromPosition"];

export function exitWithMessage(message) {
  console.log(message);
  process.exit(1);
}

export function parseGameLink(link) {
  const match = link.trim().match(GAME_LINK);
  if (!match) return null;
  const [, gameId, side, ply] = match;
  return { gameId, side: side ?? null, ply: ply == null ? null : Number(ply) };
}

export async function fetchGame(gameId, query) {
  const response = await requestGame(gameId, query);
  if (!response.ok) {
    const advice = response.status === 404 ? "게임을 찾을 수 없음" : "잠시 후 다시 시도";
    exitWithMessage(`API 오류 ${response.status}: ${advice}`);
  }
  return response.json();
}

async function requestGame(gameId, query) {
  try {
    return await fetch(`https://lichess.org/game/export/${gameId}?${query}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    exitWithMessage(`네트워크 오류: ${error.cause?.message || error.message}`);
  }
}

export const hasStandardRules = (game) => VARIANTS_WITH_STANDARD_RULES.includes(game.variant);
