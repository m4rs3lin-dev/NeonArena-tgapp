import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createSessionCookie, getSessionUser, validateTelegramInitData, type ArenaUser } from "@/lib/auth";
import { calculateRatingPair, expectedScore, nextRating } from "@/lib/elo";
import { checkersLegalMoves, createCheckersState, playCheckersMove, type CheckersState } from "@/lib/games/checkers";
import { cardBeats, cardValue, createDeck, createDurakState, createTwentyOneState, playDurakAction, playTwentyOneAction, type Card, type DurakState } from "@/lib/games/cards";
import { createInitialGameState, publicGameState } from "@/lib/games";

const botToken = "123456789:unit-test-token";
const testUser: ArenaUser = { id: "123456789", username: "arena_test", firstName: "Алиса", lastName: "Игрок", photoUrl: null };

function signedInitData(now: number, user: Record<string, unknown> = { id: 123456789, first_name: "Алиса", username: "arena_test" }, token = botToken) {
  const values: Array<[string, string]> = [
    ["auth_date", String(now)],
    ["query_id", "AAEAAAE"],
    ["user", JSON.stringify(user)],
  ];
  const dataCheck = [...values].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dataCheck).digest("hex");
  const params = new URLSearchParams(values);
  params.set("hash", hash);
  return params.toString();
}

const darkBoard = (): CheckersState["board"] => Array.from({ length: 8 }, () => Array(8).fill("."));
const emptyCheckers = (board: CheckersState["board"], extras: Partial<CheckersState> = {}): CheckersState => ({
  board, turn: 0, chain: null, pendingCaptured: [], noProgress: 0, positionCounts: {}, history: [], ...extras,
});

function card(id: string, suit: Card["suit"], rank: Card["rank"]): Card {
  return { id, suit, rank };
}

test("Telegram initData accepts an authentic, recent HMAC payload", () => {
  const now = 1_700_000_000;
  const user = validateTelegramInitData(signedInitData(now), botToken, now, 3600);
  assert.equal(user.id, "123456789");
  assert.equal(user.firstName, "Алиса");
  assert.equal(user.username, "arena_test");
});

test("Telegram initData rejects altered content, the wrong bot token, and expired auth_date", () => {
  const now = 1_700_000_000;
  const valid = signedInitData(now);
  assert.throws(() => validateTelegramInitData(valid.replace("%D0%90%D0%BB%D0%B8%D1%81%D0%B0", "Mallory"), botToken, now), /подпись/i);
  assert.throws(() => validateTelegramInitData(valid, "wrong-token", now), /подпись/i);
  assert.throws(() => validateTelegramInitData(signedInitData(now - 3601), botToken, now, 3600), /устарели/i);
});

test("Telegram initData rejects future dates, duplicate fields, and malformed users", () => {
  const now = 1_700_000_000;
  assert.throws(() => validateTelegramInitData(signedInitData(now + 31), botToken, now), /будущего/i);
  const duplicate = `${signedInitData(now)}&auth_date=${now}`;
  assert.throws(() => validateTelegramInitData(duplicate, botToken, now), /Повторяющееся/i);
  assert.throws(() => validateTelegramInitData(signedInitData(now, { id: "not-a-telegram-id" }), botToken, now), /ID пользователя/i);
});

test("signed session cookies verify identity and expiry in constant-time code path", () => {
  const now = 1_700_000_000;
  const cookie = createSessionCookie(testUser, now).split(";")[0];
  const request = new Request("https://arena.test", { headers: { cookie } });
  assert.deepEqual(getSessionUser(request, now + 30), testUser);
  assert.equal(getSessionUser(request, now + 7 * 24 * 60 * 60), null);
  const [name, value] = cookie.split("=");
  const tampered = new Request("https://arena.test", { headers: { cookie: `${name}=${value.slice(0, -2)}zz` } });
  assert.equal(getSessionUser(tampered, now + 1), null);
});

test("ELO uses the standard expectation curve and K=40 for first 30 games", () => {
  assert.equal(expectedScore(1000, 1000), 0.5);
  assert.ok(Math.abs(expectedScore(1200, 1000) - 0.7597469) < 0.00001);
  assert.equal(nextRating(1000, 1000, 1, 0), 1020);
  assert.equal(nextRating(1000, 1000, 0, 29), 980);
  assert.equal(nextRating(1000, 1000, 1, 30), 1010);
  assert.equal(nextRating(1000, 1000, 0.5, 100), 1000);
});

test("pairwise ELO awards a symmetric 20 point game to an equal-rated winner", () => {
  assert.deepEqual(calculateRatingPair(1000, 1000, 0, 0, "first"), { first: 1020, second: 980 });
  assert.deepEqual(calculateRatingPair(1000, 1000, 0, 0, "draw"), { first: 1000, second: 1000 });
});

test("Russian checkers initializes twelve pieces per side and enforces compulsory maximum capture", () => {
  const initial = createCheckersState();
  assert.equal(initial.board.flat().filter((piece) => piece.toLowerCase() === "r").length, 12);
  assert.equal(initial.board.flat().filter((piece) => piece.toLowerCase() === "b").length, 12);
  const board = darkBoard();
  board[5][0] = "r";
  board[5][4] = "r";
  board[4][1] = "b";
  const moves = checkersLegalMoves(emptyCheckers(board));
  assert.deepEqual(moves.map((move) => [move.from, move.to, move.capture]), [[[5, 0], [3, 2], [4, 1]]]);
});

test("Russian men may capture backwards and flying kings can land beyond a victim", () => {
  const manBoard = darkBoard();
  manBoard[3][2] = "r";
  manBoard[4][3] = "b";
  const backward = checkersLegalMoves(emptyCheckers(manBoard));
  assert.ok(backward.some((move) => move.from[0] === 3 && move.from[1] === 2 && move.to[0] === 5 && move.to[1] === 4));

  const kingBoard = darkBoard();
  kingBoard[6][1] = "R";
  kingBoard[3][4] = "b";
  const kingMoves = checkersLegalMoves(emptyCheckers(kingBoard));
  assert.ok(kingMoves.some((move) => move.to[0] === 2 && move.to[1] === 5));
  assert.ok(kingMoves.some((move) => move.to[0] === 1 && move.to[1] === 6));
});

test("a man promotes during a capture chain and continues capturing as a flying king", () => {
  const board = darkBoard();
  board[2][1] = "r";
  board[1][2] = "b";
  board[2][5] = "b";
  const first = playCheckersMove(emptyCheckers(board), 0, [2, 1], [0, 3]).state;
  assert.equal(first.board[0][3], "R");
  assert.equal(first.board[1][2], "b", "captured pieces remain until the whole turn ends");
  assert.deepEqual(first.pendingCaptured, ["1,2"]);
  const nextMoves = checkersLegalMoves(first, 0);
  assert.ok(nextMoves.some((move) => move.from[0] === 0 && move.from[1] === 3 && move.to[0] === 3 && move.to[1] === 6 && move.capture?.[0] === 2 && move.capture?.[1] === 5));
  const ended = playCheckersMove(first, 0, [0, 3], [3, 6]).state;
  assert.equal(ended.board[3][6], "R");
  assert.equal(ended.board[1][2], ".");
  assert.equal(ended.board[2][5], ".");
  assert.equal(ended.turn, 1);
});

test("a pending captured square is not a legal landing square", () => {
  const board = darkBoard();
  board[5][0] = "R";
  board[4][1] = "b";
  board[2][3] = "b";
  const state = emptyCheckers(board, { chain: [3, 2], pendingCaptured: ["4,1"], turn: 0 });
  state.board[3][2] = "R";
  state.board[5][0] = ".";
  const legal = checkersLegalMoves(state, 0);
  assert.ok(legal.every((move) => move.to[0] !== 4 || move.to[1] !== 1));
});

test("card deck is a shuffled, complete 36-card deck with one card per suit/rank", () => {
  const deck = createDeck();
  assert.equal(deck.length, 36);
  assert.equal(new Set(deck.map((item) => item.id)).size, 36);
  assert.deepEqual([...new Set(deck.map((item) => item.suit))].sort(), ["♠", "♥", "♦", "♣"].sort());
  assert.equal(deck.filter((item) => item.rank === "A").length, 4);
});

test("durak card beating respects suit rank and trump rules", () => {
  assert.equal(cardBeats(card("a", "♣", "8"), card("b", "♣", "9"), "♠"), true);
  assert.equal(cardBeats(card("a", "♣", "A"), card("b", "♣", "6"), "♠"), false);
  assert.equal(cardBeats(card("a", "♦", "A"), card("b", "♠", "6"), "♠"), true);
  assert.equal(cardBeats(card("a", "♠", "6"), card("b", "♥", "A"), "♠"), false);
});

test("first durak attack is capped at five cards", () => {
  const state = createDurakState();
  const attacker = state.attacker;
  const spare = state.hands[attacker][0];
  state.phase = "defend";
  state.defenderHandAtStart = 6;
  state.attackLimit = 5;
  state.table = Array.from({ length: 5 }, (_, index) => ({
    attack: card(`table-${index}`, spare.suit, spare.rank), defence: null,
  }));
  assert.throws(() => playDurakAction(state, attacker, { type: "attack", cardId: spare.id }), /слишком много/i);
});

test("21 scoring follows custom face values and reveals opponent cards only after a deal", () => {
  assert.equal(cardValue(card("j", "♣", "J")), 2);
  assert.equal(cardValue(card("q", "♦", "Q")), 3);
  assert.equal(cardValue(card("k", "♥", "K")), 4);
  assert.equal(cardValue(card("a", "♠", "A")), 11);
  const hidden = publicGameState("twentyone", { ...createInitialGameState("twentyone") }, 0, "active");
  assert.ok(Array.isArray(hidden.hands[0]));
  assert.deepEqual(hidden.hands[1], { count: 2 });
  assert.equal(typeof hidden.deck, "object");
  assert.equal("deck" in hidden && Array.isArray(hidden.deck), false);
});

test("two aces win a twenty-one deal immediately", () => {
  const state = createTwentyOneState();
  state.hands[0] = [card("first-ace", "♣", "A")];
  state.hands[1] = [card("opponent-six", "♦", "6"), card("opponent-seven", "♥", "7")];
  state.deck = [card("second-ace", "♠", "A")];
  state.totals = [11, 13];
  state.turn = 0;
  const result = playTwentyOneAction(state, 0, { type: "hit" });
  assert.equal(result.state.phase, "round-over");
  assert.deepEqual(result.state.roundResults, [1]);
  assert.deepEqual(result.state.points, [1, 0]);
  assert.equal(result.state.special[0], true);
});

test("twenty-one match ends only after five deals and both players confirm the final result", () => {
  const state = createTwentyOneState();
  state.round = 5;
  state.phase = "round-over";
  state.points = [2, 2];
  state.ready = [false, false];
  const one = playTwentyOneAction(state, 0, { type: "ready" });
  assert.equal(one.result, null);
  const final = playTwentyOneAction(one.state, 1, { type: "ready" });
  assert.deepEqual(final.result, { winner: null, reason: "Матч из пяти раздач · счёт 2:2" });
});

