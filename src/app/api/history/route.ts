import { and, desc, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { matches, ratings } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { getUserSummary } from "@/lib/db-users";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const url = new URL(request.url);
  const offset = Math.min(500, Math.max(0, Number(url.searchParams.get("offset") || 0)));
  const game = url.searchParams.get("game");
  const filters = [or(eq(matches.player1Id, user.id), eq(matches.player2Id, user.id))!];
  if (game) filters.push(eq(matches.game, game));
  const rows = await db.select().from(matches).where(and(...filters)).orderBy(desc(matches.createdAt)).limit(30).offset(offset);
  const items = await Promise.all(rows.map(async (match) => {
    const seat = match.player1Id === user.id ? 0 : 1;
    const opponentId = seat === 0 ? match.player2Id : match.player1Id;
    const opponent = opponentId?.startsWith("bot:")
      ? { id: opponentId, firstName: "Бот Арены", lastName: null, username: null, photoUrl: null }
      : await getUserSummary(opponentId || "");
    const won = match.winnerUserId === user.id;
    return {
      id: match.id,
      game: match.game,
      mode: match.mode,
      status: match.status,
      outcome: match.status !== "finished" ? "in-progress" : match.winnerUserId === null ? "draw" : won ? "win" : "loss",
      opponent,
      resultReason: match.resultReason,
      createdAt: match.createdAt,
      finishedAt: match.finishedAt,
      rated: match.rated,
      mySeat: seat,
    };
  }));
  const stats = await db.select({ game: ratings.game, rating: ratings.rating, gamesPlayed: ratings.gamesPlayed, wins: ratings.wins, draws: ratings.draws, losses: ratings.losses })
    .from(ratings).where(eq(ratings.userId, user.id));
  return Response.json({ items, stats, offset, hasMore: rows.length === 30 }, { headers: { "Cache-Control": "no-store" } });
}
