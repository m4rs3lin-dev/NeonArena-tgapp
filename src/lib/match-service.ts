import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { db } from "@/db";
import { matches, ratings, users } from "@/db/schema";
import { calculateRatingPair } from "@/lib/elo";
import { applyGameAction, chooseBotAction, createInitialGameState, gameTurnSeat, publicGameState, tickChessClock, type GameResult, type GameState } from "@/lib/games";
import { GAME_LABELS, type GameId, type MatchMode } from "@/lib/games/types";
import { getUserSummary, upsertArenaUser } from "@/lib/db-users";
import type { ArenaUser } from "@/lib/auth";

const RECONNECT_LIMIT_MS = 60_000;
type Transaction = any;
type MatchRow = typeof matches.$inferSelect;

export function matchSeat(match: Pick<MatchRow, "player1Id" | "player2Id">, userId: string) {
  if (match.player1Id === userId) return 0;
  if (match.player2Id === userId) return 1;
  return -1;
}

async function ensureRating(tx: Transaction, userId: string, game: GameId) {
  await tx.insert(ratings).values({ userId, game, rating: 1000, gamesPlayed: 0, wins: 0, draws: 0, losses: 0 }).onConflictDoNothing();
  const [row] = await tx.select().from(ratings).where(and(eq(ratings.userId, userId), eq(ratings.game, game))).for("update");
  return row || { userId, game, rating: 1000, gamesPlayed: 0, wins: 0, draws: 0, losses: 0 };
}

export async function finishMatchInTransaction(
  tx: Transaction,
  match: MatchRow,
  state: GameState,
  winnerSeat: number | null,
  reason: string,
  moves = match.moves,
) {
  if (match.status === "finished") return match;
  if (match.game === "chess" && state.clock) state.clock.running = false;
  const canRate = match.rated && match.mode !== "training" && match.player2Id && !match.player2Id.startsWith("bot:");
  if (canRate) {
    const playerIds = [match.player1Id, match.player2Id!].sort();
    const locked = new Map<string, typeof ratings.$inferSelect>();
    for (const userId of playerIds) locked.set(userId, await ensureRating(tx, userId, match.game as GameId));
    const first = locked.get(match.player1Id)!;
    const second = locked.get(match.player2Id!)!;
    const winner = winnerSeat === null ? "draw" : winnerSeat === 0 ? "first" : "second";
    const changed = calculateRatingPair(first.rating, second.rating, first.gamesPlayed, second.gamesPlayed, winner);
    const now = new Date();
    await tx.update(ratings).set({
      rating: changed.first,
      gamesPlayed: first.gamesPlayed + 1,
      wins: first.wins + (winnerSeat === 0 ? 1 : 0),
      draws: first.draws + (winnerSeat === null ? 1 : 0),
      losses: first.losses + (winnerSeat === 1 ? 1 : 0),
      updatedAt: now,
    }).where(and(eq(ratings.userId, match.player1Id), eq(ratings.game, match.game)));
    await tx.update(ratings).set({
      rating: changed.second,
      gamesPlayed: second.gamesPlayed + 1,
      wins: second.wins + (winnerSeat === 1 ? 1 : 0),
      draws: second.draws + (winnerSeat === null ? 1 : 0),
      losses: second.losses + (winnerSeat === 0 ? 1 : 0),
      updatedAt: now,
    }).where(and(eq(ratings.userId, match.player2Id!), eq(ratings.game, match.game)));
  }
  const [finished] = await tx.update(matches).set({
    status: "finished",
    state,
    moves,
    result: winnerSeat === null ? -1 : winnerSeat,
    winnerUserId: winnerSeat === null ? null : winnerSeat === 0 ? match.player1Id : match.player2Id,
    resultReason: reason,
    updatedAt: new Date(),
    finishedAt: new Date(),
  }).where(and(eq(matches.id, match.id), eq(matches.status, "active"))).returning();
  return finished || match;
}

async function profileForMatch(id: string | null) {
  if (!id) return null;
  if (id.startsWith("bot:")) return { id, username: null, firstName: "Бот Арены", lastName: null, photoUrl: null };
  const [profile] = await db.select({ id: users.id, username: users.username, firstName: users.firstName, lastName: users.lastName, photoUrl: users.photoUrl })
    .from(users).where(eq(users.id, id)).limit(1);
  return profile || getUserSummary(id);
}

export async function shapeMatch(match: MatchRow, userId: string) {
  const seat = matchSeat(match, userId);
  if (seat < 0) return null;
  const opponentId = seat === 0 ? match.player2Id : match.player1Id;
  return {
    id: match.id,
    game: match.game,
    gameLabel: GAME_LABELS[match.game as GameId] || match.game,
    mode: match.mode,
    status: match.status,
    seat,
    players: [await profileForMatch(match.player1Id), await profileForMatch(match.player2Id)],
    opponent: await profileForMatch(opponentId),
    inviteCode: seat === 0 && match.mode === "friend" && match.status === "waiting" ? match.inviteCode : null,
    inviteUrl: seat === 0 && match.mode === "friend" && match.status === "waiting" && match.inviteCode ? createInviteUrl(match.inviteCode) : null,
    rated: match.rated,
    winnerUserId: match.winnerUserId,
    resultReason: match.resultReason,
    createdAt: match.createdAt,
    finishedAt: match.finishedAt,
    moves: match.moves,
    state: publicGameState(match.game as GameId, match.state as GameState, seat, match.status),
  };
}

export function createInviteUrl(code: string) {
  const botUsername = process.env.BOT_USERNAME?.replace(/^@/, "");
  const webAppName = process.env.TELEGRAM_WEBAPP_SHORT_NAME || "arena";
  if (botUsername) return `https://t.me/${botUsername}/${encodeURIComponent(webAppName)}?startapp=${encodeURIComponent(`match_${code}`)}`;
  const base = process.env.APP_URL || "https://example.com";
  return `${base.replace(/\/$/, "")}/?invite=${encodeURIComponent(code)}`;
}

async function currentRating(tx: Transaction, userId: string, game: GameId) {
  const [row] = await tx.select({ rating: ratings.rating }).from(ratings).where(and(eq(ratings.userId, userId), eq(ratings.game, game))).limit(1);
  return row?.rating ?? 1000;
}

function activateState(state: GameState) {
  if (state.kind === "chess" && state.clock) state.clock.updatedAt = Date.now();
  return state;
}

async function findQueueMatch(tx: Transaction, user: ArenaUser, game: GameId, myRating: number) {
  const queued = await tx.select().from(matches)
    .where(and(eq(matches.game, game), eq(matches.mode, "ranked"), eq(matches.status, "waiting"), isNull(matches.player2Id), isNull(matches.inviteCode)))
    .orderBy(asc(matches.createdAt)).limit(40).for("update");
  for (const candidate of queued) {
    if (candidate.player1Id === user.id) continue;
    const otherRating = await currentRating(tx, candidate.player1Id, game);
    const elapsed = Math.max(0, Date.now() - candidate.createdAt.getTime());
    const allowedDifference = Math.min(1000, 120 + Math.floor(elapsed / 10_000) * 60);
    if (Math.abs(myRating - otherRating) <= allowedDifference) return candidate;
  }
  return null;
}

export async function createOrJoinMatch(user: ArenaUser, game: GameId, mode: MatchMode, timeControl: string, inviteCode?: string) {
  await upsertArenaUser(user);
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(730216)`);
    const now = new Date();
    if (inviteCode) {
      const [invite] = await tx.select().from(matches).where(and(eq(matches.inviteCode, inviteCode), eq(matches.status, "waiting"))).limit(1).for("update");
      if (!invite || invite.player1Id === user.id) throw new Error("Приглашение не найдено или уже занято");
      const state = activateState(invite.state as GameState);
      const [joined] = await tx.update(matches).set({
        player2Id: user.id, status: "active", state, updatedAt: now, player1SeenAt: now, player2SeenAt: now,
      }).where(and(eq(matches.id, invite.id), eq(matches.status, "waiting"))).returning();
      return joined || invite;
    }

    const existing = await tx.select().from(matches)
      .where(and(or(eq(matches.player1Id, user.id), eq(matches.player2Id, user.id)), inArray(matches.status, ["waiting", "active"])))
      .orderBy(asc(matches.createdAt)).limit(1);
    if (existing[0]) return existing[0];

    if (mode === "ranked") {
      const rating = await currentRating(tx, user.id, game);
      const queued = await findQueueMatch(tx, user, game, rating);
      if (queued) {
        const state = activateState(queued.state as GameState);
        const [joined] = await tx.update(matches).set({
          player2Id: user.id, status: "active", state, updatedAt: now, player1SeenAt: now, player2SeenAt: now,
        }).where(and(eq(matches.id, queued.id), eq(matches.status, "waiting"))).returning();
        return joined || queued;
      }
    }

    const botMode = mode === "training";
    const code = mode === "friend" ? randomBytes(6).toString("base64url") : null;
    const state = createInitialGameState(game, timeControl);
    const [created] = await tx.insert(matches).values({
      id: randomUUID(), game, mode, status: botMode ? "active" : "waiting", player1Id: user.id,
      player2Id: botMode ? `bot:${game}:${randomBytes(4).toString("hex")}` : null,
      state, moves: [], inviteCode: code, rated: !botMode,
      player1SeenAt: now, player2SeenAt: botMode ? now : null, createdAt: now, updatedAt: now,
    }).returning();
    return created;
  });
  return shapeMatch(result, user.id);
}

export async function touchMatch(matchId: string, userId: string) {
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(matches).where(eq(matches.id, matchId)).limit(1).for("update");
    if (!match || matchSeat(match, userId) < 0) return null;
    if (match.status !== "active") return match;
    const seat = matchSeat(match, userId);
    const now = new Date();
    const ownSeen = seat === 0 ? match.player1SeenAt : match.player2SeenAt;
    const opponentSeen = seat === 0 ? match.player2SeenAt : match.player1SeenAt;
    const oldEnough = (date: Date | null) => !!date && now.getTime() - date.getTime() > RECONNECT_LIMIT_MS;
    if (oldEnough(ownSeen)) {
      return finishMatchInTransaction(tx, match, match.state as GameState, 1 - seat, "Поражение: переподключение позже 60 секунд");
    }
    if (match.mode !== "training" && oldEnough(opponentSeen)) {
      const finished = await finishMatchInTransaction(tx, match, match.state as GameState, seat, "Победа: соперник не вернулся за 60 секунд");
      if (seat === 0) await tx.update(matches).set({ player1SeenAt: now }).where(eq(matches.id, match.id));
      else await tx.update(matches).set({ player2SeenAt: now }).where(eq(matches.id, match.id));
      return finished;
    }
    const updateSeen = seat === 0 ? { player1SeenAt: now } : { player2SeenAt: now };
    let state = match.state as GameState;
    if (match.game === "chess") {
      const ticked = tickChessClock(state, now.getTime());
      state = ticked.state;
      if (ticked.expiredSeat !== null) {
        return finishMatchInTransaction(tx, match, state, 1 - ticked.expiredSeat, "Время на часах закончилось");
      }
    }
    const [updated] = await tx.update(matches).set({ ...updateSeen, state }).where(eq(matches.id, match.id)).returning();
    return updated || match;
  });
}

function actionRecord(seat: number, playerId: string, action: Record<string, unknown>) {
  return { seat, playerId, action, at: new Date().toISOString() };
}

export async function submitMatchAction(matchId: string, user: ArenaUser, action: Record<string, unknown>) {
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(matches).where(eq(matches.id, matchId)).limit(1).for("update");
    if (!match || matchSeat(match, user.id) < 0) throw new Error("Партия не найдена");
    if (match.status !== "active") throw new Error("Партия уже завершена или ожидает соперника");
    const seat = matchSeat(match, user.id);
    const game = match.game as GameId;
    let state = match.state as GameState;
    let moves = [...match.moves];
    const now = new Date();
    const ownSeen = seat === 0 ? match.player1SeenAt : match.player2SeenAt;
    const opponentSeen = seat === 0 ? match.player2SeenAt : match.player1SeenAt;
    const oldEnough = (date: Date | null) => !!date && now.getTime() - date.getTime() > RECONNECT_LIMIT_MS;
    if (oldEnough(ownSeen)) {
      const lost = await finishMatchInTransaction(tx, match, state, 1 - seat, "Поражение: переподключение позже 60 секунд", moves);
      return lost;
    }
    if (match.mode !== "training" && oldEnough(opponentSeen)) {
      const won = await finishMatchInTransaction(tx, match, state, seat, "Победа: соперник не вернулся за 60 секунд", moves);
      return won;
    }
    if (game === "chess") {
      const ticked = tickChessClock(state, now.getTime());
      state = ticked.state;
      if (ticked.expiredSeat !== null) return finishMatchInTransaction(tx, match, state, 1 - ticked.expiredSeat, "Время на часах закончилось", moves);
    }

    const applied = applyGameAction(game, state, seat, action);
    state = applied.state;
    if (game === "chess") {
      state.clock.remaining[seat] += state.clock.increment;
      state.clock.updatedAt = now.getTime();
    }
    moves.push(actionRecord(seat, user.id, action));
    if (applied.result) {
      return finishMatchInTransaction(tx, match, state, applied.result.winner, applied.result.reason, moves);
    }

    const botId = match.player2Id?.startsWith("bot:") ? match.player2Id : null;
    if (match.mode === "training" && botId) {
      for (let loop = 0; loop < 20; loop += 1) {
        const turn = gameTurnSeat(game, state);
        if (game === "twentyone" && state.phase === "round-over" && !state.ready[1]) {
          // The training opponent is always ready for the next deal.
          const ready = applyGameAction(game, state, 1, { type: "ready" });
          state = ready.state;
          moves.push(actionRecord(1, botId, { type: "ready" }));
          if (ready.result) return finishMatchInTransaction(tx, match, state, ready.result.winner, ready.result.reason, moves);
          break;
        }
        if (turn !== 1) break;
        const botAction = chooseBotAction(game, state, 1);
        if (!botAction) break;
        const response = applyGameAction(game, state, 1, botAction);
        state = response.state;
        if (game === "chess") {
          state.clock.remaining[1] += state.clock.increment;
          state.clock.updatedAt = Date.now();
        }
        moves.push(actionRecord(1, botId, botAction));
        if (response.result) return finishMatchInTransaction(tx, match, state, response.result.winner, response.result.reason, moves);
        if (game !== "durak" && game !== "checkers") break;
      }
    }
    const seenUpdate = seat === 0 ? { player1SeenAt: now } : { player2SeenAt: now };
    const [updated] = await tx.update(matches).set({ state, moves, updatedAt: now, ...seenUpdate }).where(and(eq(matches.id, match.id), eq(matches.status, "active"))).returning();
    return updated || match;
  });
}

export async function findCurrentMatch(userId: string) {
  const [match] = await db.select().from(matches)
    .where(and(or(eq(matches.player1Id, userId), eq(matches.player2Id, userId)), inArray(matches.status, ["waiting", "active"])))
    .orderBy(asc(matches.createdAt)).limit(1);
  return match || null;
}
