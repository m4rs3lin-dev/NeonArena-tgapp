import { randomInt } from "node:crypto";

export const SUITS = ["♣", "♦", "♥", "♠"] as const;
export const RANKS = ["6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;
export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];
export type Card = { id: string; suit: Suit; rank: Rank };

export function secureShuffle<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function createDeck(): Card[] {
  return secureShuffle(SUITS.flatMap((suit) => RANKS.map((rank) => ({ id: `${suit}-${rank}`, suit, rank }))));
}

export function cardBeats(attack: Card, defence: Card, trump: Suit): boolean {
  if (attack.suit === defence.suit) return RANKS.indexOf(defence.rank) > RANKS.indexOf(attack.rank);
  return defence.suit === trump && attack.suit !== trump;
}

export type DurakState = {
  deck: Card[];
  hands: Card[][];
  trump: Suit;
  trumpCard: Card;
  table: Array<{ attack: Card; defence: Card | null }>;
  attacker: number;
  defender: number;
  phase: "attack" | "defend";
  defenderHandAtStart: number;
  attackLimit: number;
  firstRound: boolean;
  turn: number;
  discarded: number;
};

function drawToSix(state: DurakState, order: number[]) {
  for (const player of order) {
    while (state.hands[player].length < 6 && state.deck.length > 0) {
      const card = state.deck.pop();
      if (card) state.hands[player].push(card);
    }
  }
}

function lowestTrump(hand: Card[], trump: Suit) {
  return hand.filter((card) => card.suit === trump).sort((left, right) => RANKS.indexOf(left.rank) - RANKS.indexOf(right.rank))[0];
}

export function createDurakState(): DurakState {
  const deck = createDeck();
  const trumpCard = deck[0];
  const state: DurakState = {
    deck,
    hands: [[], []],
    trump: trumpCard.suit,
    trumpCard,
    table: [],
    attacker: 0,
    defender: 1,
    phase: "attack",
    defenderHandAtStart: 6,
    attackLimit: 5,
    firstRound: true,
    turn: 0,
    discarded: 0,
  };
  drawToSix(state, [0, 1]);
  const firstTrump = lowestTrump(state.hands[0], state.trump);
  const secondTrump = lowestTrump(state.hands[1], state.trump);
  if (secondTrump && (!firstTrump || RANKS.indexOf(secondTrump.rank) < RANKS.indexOf(firstTrump.rank))) {
    state.attacker = 1;
    state.defender = 0;
  }
  state.defenderHandAtStart = state.hands[state.defender].length;
  state.turn = state.attacker;
  return state;
}

function durakResult(state: DurakState): { winner: number | null; reason: string } | null {
  if (state.deck.length > 0) return null;
  const empty = state.hands.map((hand) => hand.length === 0);
  if (empty[0] && empty[1]) return { winner: null, reason: "Карты закончились у обоих — ничья" };
  if (empty[0]) return { winner: 0, reason: "Карты закончились — победа" };
  if (empty[1]) return { winner: 1, reason: "Карты закончились — победа" };
  return null;
}

function closeDurakFight(state: DurakState, pickedUp: boolean) {
  const oldAttacker = state.attacker;
  const oldDefender = state.defender;
  if (pickedUp) {
    for (const slot of state.table) {
      state.hands[oldDefender].push(slot.attack);
      if (slot.defence) state.hands[oldDefender].push(slot.defence);
    }
  } else {
    state.discarded += state.table.length * 2 - state.table.filter((slot) => !slot.defence).length;
  }
  state.table = [];
  drawToSix(state, [oldAttacker, oldDefender]);
  state.firstRound = false;
  if (!pickedUp) {
    state.attacker = oldDefender;
    state.defender = oldAttacker;
  }
  state.defenderHandAtStart = state.hands[state.defender].length;
  state.attackLimit = 6;
  state.phase = "attack";
  state.turn = state.attacker;
  return durakResult(state);
}

export function playDurakAction(state: DurakState, seat: number, action: Record<string, unknown>) {
  const next: DurakState = {
    ...state,
    deck: [...state.deck],
    hands: state.hands.map((hand) => [...hand]),
    table: state.table.map((slot) => ({ ...slot })),
  };
  const type = String(action.type || "");
  if (type === "attack") {
    if (seat !== next.attacker) throw new Error("Сейчас атакует соперник");
    const cardId = String(action.cardId || "");
    const handIndex = next.hands[seat].findIndex((card) => card.id === cardId);
    if (handIndex < 0) throw new Error("Эта карта не в вашей руке");
    const maxAttacks = Math.min(next.attackLimit, next.defenderHandAtStart);
    if (next.table.length >= maxAttacks) throw new Error("Слишком много карт в атаке");
    if (next.table.length > 0) {
      const ranks = new Set(next.table.flatMap((slot) => slot.defence ? [slot.attack.rank, slot.defence.rank] : [slot.attack.rank]));
      if (!ranks.has(next.hands[seat][handIndex].rank)) throw new Error("Подкинуть можно только карту совпадающего достоинства");
    }
    const [card] = next.hands[seat].splice(handIndex, 1);
    next.table.push({ attack: card, defence: null });
    next.phase = "defend";
    next.turn = next.defender;
    return { state: next, result: null as { winner: number | null; reason: string } | null };
  }
  if (type === "beat") {
    if (seat !== next.defender || next.phase !== "defend") throw new Error("Сейчас не время отбиваться");
    const slotIndex = Number(action.slotIndex);
    const cardId = String(action.cardId || "");
    const slot = next.table[slotIndex];
    const handIndex = next.hands[seat].findIndex((card) => card.id === cardId);
    if (!slot || slot.defence || handIndex < 0) throw new Error("Неверная карта или выбранная атака уже закрыта");
    const card = next.hands[seat][handIndex];
    if (!cardBeats(slot.attack, card, next.trump)) throw new Error("Эта карта не бьёт выбранную");
    next.hands[seat].splice(handIndex, 1);
    slot.defence = card;
    next.turn = next.attacker;
    return { state: next, result: null as { winner: number | null; reason: string } | null };
  }
  if (type === "take") {
    if (seat !== next.defender || next.phase !== "defend") throw new Error("Сейчас нельзя брать карты");
    const result = closeDurakFight(next, true);
    return { state: next, result };
  }
  if (type === "finish") {
    if (seat !== next.attacker || next.phase !== "defend") throw new Error("Закончить отбой может атакующий");
    if (next.table.length === 0 || next.table.some((slot) => !slot.defence)) throw new Error("Сначала нужно закрыть все карты");
    const result = closeDurakFight(next, false);
    return { state: next, result };
  }
  throw new Error("Неизвестный ход в дураке");
}

export type TwentyOneState = {
  deck: Card[];
  hands: Card[][];
  round: number;
  points: [number, number];
  roundResults: Array<0 | 1 | 2>;
  stayed: [boolean, boolean];
  special: [boolean, boolean];
  turn: number;
  phase: "playing" | "round-over";
  ready: [boolean, boolean];
  totals: [number, number];
};

export function cardValue(card: Card): number {
  if (card.rank === "J") return 2;
  if (card.rank === "Q") return 3;
  if (card.rank === "K") return 4;
  if (card.rank === "A") return 11;
  return Number(card.rank);
}

export function handTotal(hand: Card[]): number {
  return hand.reduce((total, card) => total + cardValue(card), 0);
}

function hasTwoAces(hand: Card[]) {
  return hand.filter((card) => card.rank === "A").length >= 2;
}

function nextTwentyOneRound(state: TwentyOneState, round: number): TwentyOneState {
  const deck = createDeck();
  const hands: Card[][] = [[], []];
  for (let index = 0; index < 2; index += 1) {
    hands[0].push(deck.pop()!);
    hands[1].push(deck.pop()!);
  }
  const next: TwentyOneState = {
    ...state,
    deck,
    hands,
    round,
    stayed: [false, false],
    special: [false, false],
    turn: 0,
    phase: "playing",
    ready: [false, false],
    totals: [handTotal(hands[0]), handTotal(hands[1])],
  };
  if (hasTwoAces(hands[0]) || hasTwoAces(hands[1])) {
    next.stayed = [true, true];
    settleTwentyOneRound(next);
  }
  return next;
}

export function createTwentyOneState(): TwentyOneState {
  const empty: TwentyOneState = {
    deck: [], hands: [[], []], round: 1, points: [0, 0], roundResults: [], stayed: [false, false], special: [false, false],
    turn: 0, phase: "playing", ready: [false, false], totals: [0, 0],
  };
  return nextTwentyOneRound(empty, 1);
}

function settleTwentyOneRound(state: TwentyOneState) {
  const [first, second] = state.hands;
  const firstTotal = handTotal(first);
  const secondTotal = handTotal(second);
  const firstSpecial = hasTwoAces(first);
  const secondSpecial = hasTwoAces(second);
  state.special = [firstSpecial, secondSpecial];
  state.totals = [firstTotal, secondTotal];
  let result: 0 | 1 | 2 = 0;
  if (firstSpecial !== secondSpecial) result = firstSpecial ? 1 : 2;
  else if (!firstSpecial && !secondSpecial) {
    const firstScore = firstTotal > 21 ? -1 : firstTotal;
    const secondScore = secondTotal > 21 ? -1 : secondTotal;
    result = firstScore === secondScore ? 0 : firstScore > secondScore ? 1 : 2;
  }
  state.roundResults.push(result);
  if (result === 1) state.points[0] += 1;
  if (result === 2) state.points[1] += 1;
  state.phase = "round-over";
  state.ready = [false, false];
  return state;
}

export function playTwentyOneAction(state: TwentyOneState, seat: number, action: Record<string, unknown>) {
  const next: TwentyOneState = {
    ...state,
    deck: [...state.deck],
    hands: state.hands.map((hand) => [...hand]),
    points: [...state.points] as [number, number],
    roundResults: [...state.roundResults],
    stayed: [...state.stayed] as [boolean, boolean],
    special: [...state.special] as [boolean, boolean],
    ready: [...state.ready] as [boolean, boolean],
    totals: [...state.totals] as [number, number],
  };
  const type = String(action.type || "");
  if (type === "ready") {
    if (next.phase !== "round-over") throw new Error("Раунд ещё не закончен");
    next.ready[seat] = true;
    if (next.ready[0] && next.ready[1] && next.round < 5) return { state: nextTwentyOneRound(next, next.round + 1), result: null as { winner: number | null; reason: string } | null };
    if (next.round >= 5 && next.ready[0] && next.ready[1]) {
      const winner = next.points[0] === next.points[1] ? null : next.points[0] > next.points[1] ? 0 : 1;
      return { state: next, result: { winner, reason: `Матч из пяти раздач · счёт ${next.points[0]}:${next.points[1]}` } };
    }
    return { state: next, result: null as { winner: number | null; reason: string } | null };
  }
  if (next.phase !== "playing" || seat !== next.turn || next.stayed[seat]) throw new Error("Сейчас не ваш ход");
  if (type === "hit") {
    const card = next.deck.pop();
    if (!card) throw new Error("В колоде больше нет карт");
    next.hands[seat].push(card);
    next.totals[seat] = handTotal(next.hands[seat]);
    if (hasTwoAces(next.hands[seat])) {
      next.stayed = [true, true];
      settleTwentyOneRound(next);
      return { state: next, result: null as { winner: number | null; reason: string } | null };
    }
    if (next.totals[seat] > 21) next.stayed[seat] = true;
  } else if (type === "stay") {
    next.stayed[seat] = true;
  } else {
    throw new Error("Выберите: взять карту или остановиться");
  }

  if (next.stayed[0] && next.stayed[1]) {
    settleTwentyOneRound(next);
  } else {
    const other = 1 - seat;
    if (next.stayed[other]) next.turn = seat;
    else next.turn = other;
  }
  return { state: next, result: null as { winner: number | null; reason: string } | null };
}
