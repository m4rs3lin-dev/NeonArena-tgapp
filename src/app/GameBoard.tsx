"use client";

import { useState } from "react";
import type { MatchView } from "@/lib/client-types";

type Card = { id: string; suit: string; rank: string };
type Props = {
  match: MatchView;
  busy: boolean;
  onAction: (action: Record<string, unknown>) => void;
};

const CHESS_GLYPHS: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟", K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙" };
const CHECKER_GLYPHS: Record<string, string> = { r: "●", R: "✦", b: "●", B: "✦" };
const SUIT_COLORS: Record<string, string> = { "♦": "red", "♥": "red", "♠": "black", "♣": "black" };
const FILES = "abcdefgh";

function cardPoints(card: Card) {
  if (card.rank === "J") return 2;
  if (card.rank === "Q") return 3;
  if (card.rank === "K") return 4;
  if (card.rank === "A") return 11;
  return Number(card.rank);
}

function handTotal(cards: Card[]) {
  return cards.reduce((total, card) => total + cardPoints(card), 0);
}

function piecesFromFen(fen: string) {
  const placement = fen.split(" ")[0] || "";
  return placement.split("/").map((line) => {
    const row: string[] = [];
    for (const char of line) {
      if (/\d/.test(char)) for (let count = 0; count < Number(char); count += 1) row.push("");
      else row.push(char);
    }
    return row;
  });
}

function ChessBoard({ match, busy, onAction }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const state = match.state;
  const legal = (state.legalActions || []) as Array<{ from: string; to: string; promotion?: string | null }>;
  const board = piecesFromFen(state.fen);
  const turnColor = state.fen.split(" ")[1] === "w" ? 0 : 1;
  const canMove = match.status === "active" && match.seat === turnColor && !busy;
  const orientedRows = match.seat === 0 ? [...Array(8).keys()] : [...Array(8).keys()].reverse();
  const orientedCols = match.seat === 0 ? [...Array(8).keys()] : [...Array(8).keys()].reverse();

  function clickSquare(row: number, col: number) {
    if (!canMove) return;
    const square = `${FILES[col]}${8 - row}`;
    if (selected && legal.some((move) => move.from === selected && move.to === square)) {
      const move = legal.find((candidate) => candidate.from === selected && candidate.to === square);
      onAction({ type: "move", from: selected, to: square, promotion: move?.promotion || "q" });
      setSelected(null);
      return;
    }
    const piece = board[row]?.[col] || "";
    const ownPiece = piece && (match.seat === 0 ? piece === piece.toUpperCase() : piece === piece.toLowerCase());
    if (ownPiece && legal.some((move) => move.from === square)) setSelected(square);
    else setSelected(null);
  }

  return <div className="board-frame chess-frame">
    <div className="board-coordinates chess-coordinates"><span>8</span><span>7</span><span>6</span><span>5</span><span>4</span><span>3</span><span>2</span><span>1</span></div>
    <div className="chess-board" role="grid" aria-label="Шахматная доска">
      {orientedRows.flatMap((row) => orientedCols.map((col) => {
        const square = `${FILES[col]}${8 - row}`;
        const piece = board[row]?.[col] || "";
        const targets = legal.filter((move) => move.from === selected);
        const target = targets.some((move) => move.to === square);
        const lastMove = (state.moves || []).at(-1);
        const light = (row + col) % 2 === 0;
        return <button key={square} aria-label={`${square}${piece ? ` ${piece}` : ""}`} className={`chess-square ${light ? "light" : "dark"} ${selected === square ? "selected" : ""} ${target ? "target" : ""} ${lastMove?.from === square || lastMove?.to === square ? "last-move" : ""}`} onClick={() => clickSquare(row, col)}>
          {piece && <span className={`chess-piece ${piece === piece.toUpperCase() ? "white-piece" : "black-piece"}`}>{CHESS_GLYPHS[piece]}</span>}
          {target && !piece && <i className="move-dot" />}
          {col === (match.seat === 0 ? 0 : 7) && <small className="square-rank">{8 - row}</small>}
          {row === (match.seat === 0 ? 7 : 0) && <small className="square-file">{FILES[col]}</small>}
        </button>;
      }))}
    </div>
    <div className="board-footer"><span>♔ Белые</span><span>♚ Чёрные</span></div>
  </div>;
}

function CheckersBoard({ match, busy, onAction }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const state = match.state;
  const board = state.board as string[][];
  const legal = (state.legalActions || []) as Array<{ from: [number, number]; to: [number, number]; capture?: [number, number] }>;
  const canMove = match.status === "active" && state.turn === match.seat && !busy;
  const rows = match.seat === 0 ? [...Array(8).keys()] : [...Array(8).keys()].reverse();
  const cols = match.seat === 0 ? [...Array(8).keys()] : [...Array(8).keys()].reverse();
  const selectedPoint = selected?.split(",").map(Number) as [number, number] | undefined;
  const key = (point: [number, number]) => point.join(",");

  function clickCell(row: number, col: number) {
    if (!canMove) return;
    const cellKey = `${row},${col}`;
    if (selectedPoint && legal.some((move) => key(move.from) === selected && key(move.to) === cellKey)) {
      onAction({ type: "move", from: selectedPoint, to: [row, col] });
      setSelected(null);
      return;
    }
    const piece = board[row]?.[col];
    const own = piece && piece !== "." && (match.seat === 0 ? piece.toLowerCase() === "r" : piece.toLowerCase() === "b");
    if (own && legal.some((move) => key(move.from) === cellKey)) setSelected(cellKey);
    else setSelected(null);
  }

  return <div className="board-frame checkers-frame">
    <div className="checkers-board" role="grid" aria-label="Доска для русских шашек">
      {rows.flatMap((row) => cols.map((col) => {
        const cell = board[row]?.[col] || ".";
        const cellKey = `${row},${col}`;
        const isTarget = legal.some((move) => key(move.to) === cellKey && key(move.from) === selected);
        const dark = (row + col) % 2 === 1;
        const captured = (state.pendingCaptured || []).includes(cellKey);
        return <button key={cellKey} className={`checker-square ${dark ? "dark" : "light"} ${selected === cellKey ? "selected" : ""} ${isTarget ? "target" : ""}`} onClick={() => clickCell(row, col)}>
          {cell !== "." && <span className={`checker-piece ${cell.toLowerCase() === "r" ? "red-piece" : "blue-piece"} ${cell === cell.toUpperCase() ? "king" : ""} ${captured ? "pending-capture" : ""}`}>{CHECKER_GLYPHS[cell]}</span>}
          {isTarget && cell === "." && <i className="move-dot" />}
        </button>;
      }))}
    </div>
    <div className="board-footer"><span>🔴 Ваши шашки</span><span>Обязательное взятие</span></div>
  </div>;
}

function PlayingCard({ card, hidden = false, selected = false, onClick }: { card?: Card; hidden?: boolean; selected?: boolean; onClick?: () => void }) {
  if (hidden || !card) return <div className="playing-card card-hidden"><span>✦</span></div>;
  const color = SUIT_COLORS[card.suit] || "black";
  return <button className={`playing-card ${color} ${selected ? "selected" : ""}`} onClick={onClick} type="button">
    <span className="card-corner">{card.rank}<i>{card.suit}</i></span>
    <span className="card-suit">{card.suit}</span>
    <span className="card-corner bottom">{card.rank}<i>{card.suit}</i></span>
  </button>;
}

function DurakBoard({ match, busy, onAction }: Props) {
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const state = match.state;
  const seat = match.seat;
  const hand = (state.hands?.[seat] || []) as Card[];
  const opponentHand = state.hands?.[1 - seat];
  const opponentCount = Array.isArray(opponentHand) ? opponentHand.length : opponentHand?.count || 0;
  const table = state.table as Array<{ attack: Card; defence: Card | null }>;
  const myTurnToAttack = state.attacker === seat;
  const myTurnToDefend = state.defender === seat && state.phase === "defend";
  const canAct = match.status === "active" && !busy;
  const allCovered = table.length > 0 && table.every((slot) => slot.defence);
  const maxAttacks = Math.min(state.attackLimit || 6, state.defenderHandAtStart || 6);

  function clickCard(card: Card) {
    if (!canAct) return;
    if (myTurnToAttack && (state.phase === "attack" || state.phase === "defend")) {
      if (state.phase === "defend" && allCovered) return;
      onAction({ type: "attack", cardId: card.id });
      return;
    }
    if (myTurnToDefend) {
      setSelectedCard((current) => current === card.id ? null : card.id);
      if (selectedSlot !== null) {
        onAction({ type: "beat", slotIndex: selectedSlot, cardId: card.id });
        setSelectedSlot(null);
        setSelectedCard(null);
      }
    }
  }

  function clickSlot(index: number) {
    if (!myTurnToDefend || busy || table[index]?.defence) return;
    if (selectedCard) {
      onAction({ type: "beat", slotIndex: index, cardId: selectedCard });
      setSelectedCard(null);
      setSelectedSlot(null);
    } else setSelectedSlot(index);
  }

  return <div className="card-table durak-table">
    <div className="card-opponent-row"><div className="mini-avatar">{match.opponent?.firstName?.[0] || "?"}</div><div className="opponent-count">{opponentCount} <span>карт</span></div><div className="card-backs">{Array.from({ length: Math.min(opponentCount, 7) }, (_, i) => <PlayingCard key={i} hidden />)}</div></div>
    <div className="durak-center-row">
      <div className="deck-stack"><div className="deck-count">колода · {state.deck?.count ?? 0}</div><PlayingCard hidden /><div className="trump-card"><PlayingCard card={state.trumpCard} /><span>козырь {state.trump}</span></div></div>
      <div className="durak-field">
        <div className="durak-table-cards">
          {table.length ? table.map((slot, index) => <button key={`${slot.attack.id}-${index}`} className={`durak-slot ${selectedSlot === index ? "selected" : ""}`} onClick={() => clickSlot(index)} disabled={!myTurnToDefend || !!slot.defence}>
            <PlayingCard card={slot.attack} />{slot.defence && <span className="cover-card"><PlayingCard card={slot.defence} /></span>}
            {!slot.defence && <span className="slot-caption">{index + 1}</span>}
          </button>) : <div className="table-empty"><span>✦</span><small>Поле боя</small></div>}
        </div>
        <div className="turn-callout">{state.phase === "attack" ? (myTurnToAttack ? "Ваш ход · атакуйте" : "Соперник атакует") : (myTurnToDefend ? "Ваш ход · бейте или берите" : myTurnToAttack ? "Вы можете подкинуть" : "Ожидаем отбоя")}</div>
      </div>
    </div>
    <div className="player-hand-area"><div className="hand-title"><span>ВАША РУКА</span><span>{hand.length} карт · лимит атаки {maxAttacks}</span></div><div className="player-hand">{hand.map((card) => <PlayingCard key={card.id} card={card} selected={selectedCard === card.id} onClick={() => clickCard(card)} />)}</div></div>
    {myTurnToDefend && <div className="table-actions"><button className="secondary-action" disabled={!canAct} onClick={() => onAction({ type: "take" })}>Взять карты</button><span>Выберите карту, затем карту соперника</span></div>}
    {myTurnToAttack && allCovered && <div className="table-actions"><button className="secondary-action" disabled={!canAct} onClick={() => onAction({ type: "finish" })}>Завершить отбой</button></div>}
  </div>;
}

function TwentyOneBoard({ match, busy, onAction }: Props) {
  const state = match.state;
  const seat = match.seat;
  const mine = state.hands?.[seat];
  const theirs = state.hands?.[1 - seat];
  const hand = Array.isArray(mine) ? mine as Card[] : [];
  const opponentCount = Array.isArray(theirs) ? theirs.length : theirs?.count || 0;
  const canMove = match.status === "active" && state.phase === "playing" && state.turn === seat && !busy;
  const over = state.phase === "round-over" || match.status === "finished";
  const winnerForRound = state.roundResults?.at(-1);
  const scoreLabel = winnerForRound === 0 ? "НИЧЬЯ" : winnerForRound === seat + 1 ? "ВЫ ЗАБРАЛИ РАЗДАЧУ" : "РАЗДАЧА СОПЕРНИКА";
  const resultText = state.special?.[seat] ? "ДВА ТУЗА · ПОБЕДА" : handTotal(hand) > 21 ? "ПЕРЕБОР" : scoreLabel;

  return <div className="twentyone-table">
    <div className="twentyone-score"><div><span>РАЗДАЧА</span><strong>{state.round}<small> / 5</small></strong></div><div className="round-score"><span>СЧЁТ</span><strong>{state.points?.[seat] || 0}<i>:</i>{state.points?.[1 - seat] || 0}</strong></div><div><span>КОЛОДА</span><strong>{state.deck?.count ?? 0}</strong></div></div>
    <div className="twentyone-opponent"><div className="opponent-label"><span className="mini-avatar">{match.opponent?.firstName?.[0] || "?"}</span><span>{match.opponent?.firstName || "Соперник"}</span><b>{Array.isArray(theirs) ? handTotal(theirs) : "••"}</b></div><div className="card-backs">{Array.from({ length: Math.min(opponentCount, 6) }, (_, index) => <PlayingCard key={index} hidden />)}</div></div>
    <div className="blackjack-center"><div className="blackjack-orbit"><span>21</span></div><div className="blackjack-vs">VS</div></div>
    <div className={`twentyone-own ${over ? "reveal" : ""}`}><div className="hand-title"><span>ВАША РУКА</span><strong>{state.totals?.[seat] ?? handTotal(hand)}<small> очков</small></strong></div><div className="player-hand">{hand.map((card) => <PlayingCard key={card.id} card={card} />)}</div></div>
    {over && <div className="round-result">{resultText}</div>}
    <div className="twentyone-actions">
      {!over && <><button className="hit-button" disabled={!canMove} onClick={() => onAction({ type: "hit" })}><span>＋</span>ЕЩЁ КАРТУ</button><button className="stay-button" disabled={!canMove} onClick={() => onAction({ type: "stay" })}>СТОП</button></>}
      {over && match.status === "active" && <button className="hit-button next-deal" disabled={busy || state.ready?.[seat]} onClick={() => onAction({ type: "ready" })}>{state.round < 5 ? "СЛЕДУЮЩАЯ РАЗДАЧА" : "ЗАВЕРШИТЬ МАТЧ"}<span>→</span></button>}
      {over && match.status === "active" && state.ready?.[seat] && <span className="ready-note">Ждём соперника…</span>}
    </div>
    <div className="table-footnote">Валет · 2 &nbsp; Дама · 3 &nbsp; Король · 4 &nbsp; Туз · 11<br />Два туза — мгновенная победа</div>
  </div>;
}

export default function GameBoard({ match, busy, onAction }: Props) {
  if (match.game === "chess") return <ChessBoard match={match} busy={busy} onAction={onAction} />;
  if (match.game === "checkers") return <CheckersBoard match={match} busy={busy} onAction={onAction} />;
  if (match.game === "durak") return <DurakBoard match={match} busy={busy} onAction={onAction} />;
  return <TwentyOneBoard match={match} busy={busy} onAction={onAction} />;
}
