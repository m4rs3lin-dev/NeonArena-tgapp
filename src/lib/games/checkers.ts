export type CheckersPiece = "r" | "R" | "b" | "B" | ".";
export type CheckersBoard = CheckersPiece[][];
export type BoardPoint = [number, number];
export type CheckersMove = { from: BoardPoint; to: BoardPoint; capture?: BoardPoint };
export type CheckersState = {
  board: CheckersBoard;
  turn: number;
  chain: BoardPoint | null;
  pendingCaptured: string[];
  noProgress: number;
  positionCounts: Record<string, number>;
  history: string[];
};

const DIRECTIONS: BoardPoint[] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const keyOf = ([row, col]: BoardPoint) => `${row},${col}`;
const inside = (row: number, col: number) => row >= 0 && row < 8 && col >= 0 && col < 8;
const cloneBoard = (board: CheckersBoard): CheckersBoard => board.map((row) => [...row]);
const sideOf = (piece: CheckersPiece) => piece === "r" || piece === "R" ? 0 : piece === "b" || piece === "B" ? 1 : -1;
const isKing = (piece: CheckersPiece) => piece === "R" || piece === "B";

export function createCheckersState(): CheckersState {
  const board = Array.from({ length: 8 }, () => Array<CheckersPiece>(8).fill("."));
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 8; col += 1) if ((row + col) % 2 === 1) board[row][col] = "b";
  }
  for (let row = 5; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) if ((row + col) % 2 === 1) board[row][col] = "r";
  }
  const signature = positionKey(board, 0);
  return { board, turn: 0, chain: null, pendingCaptured: [], noProgress: 0, positionCounts: { [signature]: 1 }, history: [] };
}

function positionKey(board: CheckersBoard, turn: number) {
  return `${board.map((row) => row.join("")).join("/")}:${turn}`;
}

function occupied(board: CheckersBoard, row: number, col: number, pending: Set<string>) {
  return inside(row, col) && !pending.has(`${row},${col}`) && board[row][col] !== ".";
}

function blockedLanding(board: CheckersBoard, row: number, col: number, pending: Set<string>) {
  return !inside(row, col) || pending.has(`${row},${col}`) || board[row][col] !== ".";
}

function capturesFrom(board: CheckersBoard, from: BoardPoint, seat: number, pending: Set<string>): CheckersMove[] {
  const [row, col] = from;
  const piece = board[row]?.[col];
  if (!piece || piece === "." || sideOf(piece) !== seat) return [];
  const moves: CheckersMove[] = [];
  if (!isKing(piece)) {
    for (const [dr, dc] of DIRECTIONS) {
      const middleRow = row + dr;
      const middleCol = col + dc;
      const landingRow = row + dr * 2;
      const landingCol = col + dc * 2;
      if (!inside(landingRow, landingCol)) continue;
      if (!occupied(board, middleRow, middleCol, pending)) continue;
      if (sideOf(board[middleRow][middleCol]) === seat) continue;
      if (blockedLanding(board, landingRow, landingCol, pending)) continue;
      moves.push({ from, to: [landingRow, landingCol], capture: [middleRow, middleCol] });
    }
    return moves;
  }

  for (const [dr, dc] of DIRECTIONS) {
    let scanRow = row + dr;
    let scanCol = col + dc;
    let victim: BoardPoint | null = null;
    while (inside(scanRow, scanCol)) {
      if (pending.has(`${scanRow},${scanCol}`)) {
        scanRow += dr;
        scanCol += dc;
        continue;
      }
      const pieceAt = board[scanRow][scanCol];
      if (pieceAt !== ".") {
        if (victim || sideOf(pieceAt) === seat) break;
        victim = [scanRow, scanCol];
      } else if (victim) {
        moves.push({ from, to: [scanRow, scanCol], capture: victim });
      }
      scanRow += dr;
      scanCol += dc;
    }
  }
  return moves;
}

function bestCaptureLength(
  board: CheckersBoard,
  from: BoardPoint,
  seat: number,
  pending: Set<string>,
): { length: number; firstMoves: CheckersMove[] } {
  const possible = capturesFrom(board, from, seat, pending);
  if (!possible.length) return { length: 0, firstMoves: [] };
  let best = 0;
  const firstMoves: CheckersMove[] = [];
  for (const move of possible) {
    const nextBoard = cloneBoard(board);
    const movingPiece = nextBoard[move.from[0]][move.from[1]];
    nextBoard[move.from[0]][move.from[1]] = ".";
    const promoted = !isKing(movingPiece) && ((seat === 0 && move.to[0] === 0) || (seat === 1 && move.to[0] === 7));
    const landingPiece: CheckersPiece = promoted ? seat === 0 ? "R" : "B" : movingPiece;
    nextBoard[move.to[0]][move.to[1]] = landingPiece;
    const nextPending = new Set(pending);
    if (move.capture) nextPending.add(keyOf(move.capture));
    const continuation = bestCaptureLength(nextBoard, move.to, seat, nextPending);
    const length = 1 + continuation.length;
    if (length > best) {
      best = length;
      firstMoves.length = 0;
      firstMoves.push(move);
    } else if (length === best) {
      firstMoves.push(move);
    }
  }
  return { length: best, firstMoves };
}

function simpleMovesFrom(board: CheckersBoard, from: BoardPoint, seat: number, pending: Set<string>): CheckersMove[] {
  const [row, col] = from;
  const piece = board[row]?.[col];
  if (!piece || piece === "." || sideOf(piece) !== seat) return [];
  const moves: CheckersMove[] = [];
  if (isKing(piece)) {
    for (const [dr, dc] of DIRECTIONS) {
      let nextRow = row + dr;
      let nextCol = col + dc;
      while (inside(nextRow, nextCol) && !blockedLanding(board, nextRow, nextCol, pending)) {
        moves.push({ from, to: [nextRow, nextCol] });
        nextRow += dr;
        nextCol += dc;
      }
    }
    return moves;
  }
  const direction = seat === 0 ? -1 : 1;
  for (const dc of [-1, 1]) {
    const nextRow = row + direction;
    const nextCol = col + dc;
    if (inside(nextRow, nextCol) && !blockedLanding(board, nextRow, nextCol, pending)) {
      moves.push({ from, to: [nextRow, nextCol] });
    }
  }
  return moves;
}

export function checkersLegalMoves(state: CheckersState, seat = state.turn): CheckersMove[] {
  if (seat !== state.turn) return [];
  const pending = new Set(state.pendingCaptured);
  if (state.chain) {
    const continuation = bestCaptureLength(state.board, state.chain, seat, pending);
    return continuation.length > 0 ? continuation.firstMoves : [];
  }
  let globalBest = 0;
  let captures: CheckersMove[] = [];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if (sideOf(state.board[row][col]) !== seat) continue;
      const result = bestCaptureLength(state.board, [row, col], seat, pending);
      if (result.length > globalBest) {
        globalBest = result.length;
        captures = result.firstMoves;
      } else if (result.length === globalBest && result.length > 0) {
        captures.push(...result.firstMoves);
      }
    }
  }
  if (globalBest > 0) return captures;
  const moves: CheckersMove[] = [];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) moves.push(...simpleMovesFrom(state.board, [row, col], seat, pending));
  }
  return moves;
}

export function playCheckersMove(state: CheckersState, seat: number, from: BoardPoint, to: BoardPoint) {
  const move = checkersLegalMoves(state, seat).find((candidate) => candidate.from[0] === from[0] && candidate.from[1] === from[1] && candidate.to[0] === to[0] && candidate.to[1] === to[1]);
  if (!move) throw new Error("Так ходить нельзя: обязательное взятие или неверная клетка");
  const next: CheckersState = {
    ...state,
    board: cloneBoard(state.board),
    pendingCaptured: [...state.pendingCaptured],
    history: [...state.history],
    positionCounts: { ...state.positionCounts },
  };
  const piece = next.board[from[0]][from[1]];
  next.board[from[0]][from[1]] = ".";
  const wasMan = !isKing(piece);
  const promoted = wasMan && ((seat === 0 && to[0] === 0) || (seat === 1 && to[0] === 7));
  next.board[to[0]][to[1]] = promoted ? seat === 0 ? "R" : "B" : piece;
  if (move.capture) next.pendingCaptured.push(keyOf(move.capture));
  next.noProgress = move.capture || wasMan ? 0 : next.noProgress + 1;
  next.history.push(`${seat}:${from.join("")}-${to.join("")}${move.capture ? "x" : ""}`);

  if (move.capture) {
    next.chain = to;
    if (checkersLegalMoves(next, seat).length > 0) return { state: next, result: null as { winner: number | null; reason: string } | null };
  }

  for (const captured of next.pendingCaptured) {
    const [row, col] = captured.split(",").map(Number);
    next.board[row][col] = ".";
  }
  next.pendingCaptured = [];
  next.chain = null;
  next.turn = 1 - seat;
  const key = positionKey(next.board, next.turn);
  next.positionCounts[key] = (next.positionCounts[key] || 0) + 1;
  const nextMoves = checkersLegalMoves(next, next.turn);
  if (!nextMoves.length) return { state: next, result: { winner: seat, reason: "У соперника нет легальных ходов" } };
  if ((next.positionCounts[key] || 0) >= 3) return { state: next, result: { winner: null, reason: "Троекратное повторение позиции" } };
  if (next.noProgress >= 30) return { state: next, result: { winner: null, reason: "30 ходов без взятий и движения шашек" } };
  if (next.history.length >= 200) return { state: next, result: { winner: null, reason: "Лимит ходов: ничья" } };
  return { state: next, result: null as { winner: number | null; reason: string } | null };
}
