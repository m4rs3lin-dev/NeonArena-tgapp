import { Chess, type Square } from "chess.js";
import { createCheckersState, checkersLegalMoves, playCheckersMove, type BoardPoint, type CheckersState } from "@/lib/games/checkers";
import { cardBeats, createDurakState, createTwentyOneState, playDurakAction, playTwentyOneAction, RANKS, type DurakState, type TwentyOneState } from "@/lib/games/cards";
import type { GameId } from "@/lib/games/types";

export type GameState = Record<string, any>;
export type GameResult = { winner: number | null; reason: string };

export function createInitialGameState(game: GameId, timeControl = "5+0"): GameState {
  if (game === "chess") {
    const [minutes, increment] = timeControl.split("+").map(Number);
    const start = Math.max(1, Math.min(60, minutes || 5)) * 60_000;
    return {
      kind: "chess", timeControl, fen: new Chess().fen(), pgn: "", moves: [],
      clock: { remaining: [start, start], increment: Math.max(0, Math.min(60, increment || 0)) * 1000, updatedAt: Date.now(), running: true },
    };
  }
  if (game === "checkers") return { kind: "checkers", ...createCheckersState() };
  if (game === "durak") return { kind: "durak", ...createDurakState() };
  return { kind: "twentyone", ...createTwentyOneState() };
}

export function gameTurnSeat(game: GameId, state: GameState): number | null {
  if (game === "chess") return new Chess(state.fen).turn() === "w" ? 0 : 1;
  if (game === "checkers") return state.turn;
  if (game === "durak") return state.turn;
  return state.phase === "playing" ? state.turn : null;
}

export function getLegalActions(game: GameId, state: GameState, seat: number): unknown[] {
  if (game === "chess") {
    if (gameTurnSeat(game, state) !== seat) return [];
    return new Chess(state.fen).moves({ verbose: true }).map((move) => ({ from: move.from, to: move.to, promotion: move.promotion || null, san: move.san }));
  }
  if (game === "checkers") return checkersLegalMoves(state as CheckersState, seat);
  return [];
}

export function applyGameAction(game: GameId, state: GameState, seat: number, action: Record<string, unknown>): { state: GameState; result: GameResult | null } {
  if (game === "chess") {
    const chess = new Chess(state.fen);
    if (gameTurnSeat(game, state) !== seat) throw new Error("Сейчас ход соперника");
    const from = String(action.from || "");
    const to = String(action.to || "");
    const promotion = typeof action.promotion === "string" ? action.promotion : "q";
    let move;
    try {
      move = chess.move({ from: from as Square, to: to as Square, promotion });
    } catch {
      throw new Error("Недопустимый шахматный ход");
    }
    const next: GameState = { ...state, fen: chess.fen(), pgn: chess.pgn(), moves: [...state.moves, move.san], clock: { ...state.clock } };
    if (chess.isCheckmate()) return { state: next, result: { winner: seat, reason: "Мат" } };
    if (chess.isDraw()) return { state: next, result: { winner: null, reason: chess.isStalemate() ? "Пат" : "Ничья по правилам шахмат" } };
    return { state: next, result: null };
  }
  if (game === "checkers") {
    const from = action.from as BoardPoint;
    const to = action.to as BoardPoint;
    if (!Array.isArray(from) || !Array.isArray(to) || from.length !== 2 || to.length !== 2) throw new Error("Укажите начальную и конечную клетку");
    const moved = playCheckersMove(state as CheckersState, seat, [Number(from[0]), Number(from[1])], [Number(to[0]), Number(to[1])]);
    return { state: { kind: "checkers", ...moved.state }, result: moved.result };
  }
  if (game === "durak") {
    const moved = playDurakAction(state as DurakState, seat, action);
    return { state: { kind: "durak", ...moved.state }, result: moved.result };
  }
  const moved = playTwentyOneAction(state as TwentyOneState, seat, action);
  return { state: { kind: "twentyone", ...moved.state }, result: moved.result };
}

export function chooseBotAction(game: GameId, state: GameState, seat: number): Record<string, unknown> | null {
  if (game === "chess") {
    if (gameTurnSeat(game, state) !== seat) return null;
    const chess = new Chess(state.fen);
    const moves = chess.moves({ verbose: true });
    if (!moves.length) return null;
    const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const scored = moves.map((move) => ({ move, score: (move.captured ? values[move.captured] : 0) + (move.promotion ? values[move.promotion] : 0) + Math.random() * 0.25 }));
    scored.sort((a, b) => b.score - a.score);
    const move = scored[0].move;
    return { type: "move", from: move.from, to: move.to, promotion: move.promotion || "q" };
  }
  if (game === "checkers") {
    const moves = checkersLegalMoves(state as CheckersState, seat);
    if (!moves.length) return null;
    const move = moves[Math.floor(Math.random() * moves.length)];
    return { type: "move", from: move.from, to: move.to };
  }
  if (game === "durak") {
    const durak = state as DurakState;
    if (durak.phase === "attack" || (durak.phase === "defend" && seat === durak.attacker)) {
      const maxAttacks = Math.min(durak.attackLimit, durak.defenderHandAtStart);
      const ranks = new Set(durak.table.flatMap((slot) => slot.defence ? [slot.attack.rank, slot.defence.rank] : [slot.attack.rank]));
      const card = durak.hands[seat].find((candidate) => durak.table.length === 0 || ranks.has(candidate.rank));
      if (card && durak.table.length < maxAttacks && !(durak.phase === "defend" && durak.table.every((slot) => slot.defence))) {
        return { type: "attack", cardId: card.id };
      }
      if (durak.phase === "defend" && durak.table.length && durak.table.every((slot) => slot.defence)) return { type: "finish" };
    }
    if (durak.phase === "defend" && seat === durak.defender) {
      for (let slotIndex = 0; slotIndex < durak.table.length; slotIndex += 1) {
        const slot = durak.table[slotIndex];
        if (slot.defence) continue;
        const cards = durak.hands[seat].filter((card) => cardBeats(slot.attack, card, durak.trump))
          .sort((a, b) => {
            const cost = (card: typeof a) => (card.suit === durak.trump ? 100 : 0) + RANKS.indexOf(card.rank);
            return cost(a) - cost(b);
          });
        if (cards[0]) return { type: "beat", slotIndex, cardId: cards[0].id };
      }
      return { type: "take" };
    }
    return null;
  }
  const game21 = state as TwentyOneState;
  if (game21.phase === "round-over") return game21.ready[seat] ? null : { type: "ready" };
  if (game21.turn !== seat) return null;
  if (game21.special[seat] || game21.totals[seat] >= 18) return { type: "stay" };
  return { type: "hit" };
}

export function publicGameState(game: GameId, state: GameState, viewerSeat: number, status: string) {
  const common: GameState = { ...state };
  if (game === "durak") {
    common.hands = state.hands.map((hand: unknown[], index: number) => index === viewerSeat || status === "finished" ? hand : { count: hand.length });
    common.deck = { count: state.deck.length };
  }
  if (game === "twentyone") {
    common.hands = state.hands.map((hand: unknown[], index: number) => index === viewerSeat || state.phase === "round-over" || status === "finished" ? hand : { count: hand.length });
    common.deck = { count: state.deck.length };
  }
  if (game === "chess") {
    common.legalActions = getLegalActions(game, state, viewerSeat);
  }
  if (game === "checkers") {
    common.legalActions = getLegalActions(game, state, viewerSeat);
  }
  return common;
}

export function tickChessClock(state: GameState, now = Date.now()) {
  if (!state.clock?.running) return { state, expiredSeat: null as number | null };
  const chess = new Chess(state.fen);
  const activeSeat = chess.turn() === "w" ? 0 : 1;
  const elapsed = Math.max(0, now - Number(state.clock.updatedAt || now));
  const remaining = [...state.clock.remaining] as number[];
  remaining[activeSeat] = Math.max(0, remaining[activeSeat] - elapsed);
  const next = { ...state, clock: { ...state.clock, remaining, updatedAt: now } };
  return { state: next, expiredSeat: remaining[activeSeat] <= 0 ? activeSeat : null };
}
