import { and, desc, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { matches, preferences, ratings, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { GAME_LABELS, GAMES } from "@/lib/games/types";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = getSessionUser(request);
  if (!session) return jsonError("Требуется авторизация", 401);
  const [user] = await db.select({ id: users.id, username: users.username, firstName: users.firstName, lastName: users.lastName, photoUrl: users.photoUrl, createdAt: users.createdAt })
    .from(users).where(eq(users.id, session.id)).limit(1);
  const ratingRows = await db.select().from(ratings).where(eq(ratings.userId, session.id));
  const [settings] = await db.select().from(preferences).where(eq(preferences.userId, session.id)).limit(1);
  const history = await db.select({ game: matches.game, winnerUserId: matches.winnerUserId, status: matches.status, rated: matches.rated })
    .from(matches).where(and(or(eq(matches.player1Id, session.id), eq(matches.player2Id, session.id)), eq(matches.status, "finished"))).orderBy(desc(matches.finishedAt)).limit(100);
  const games = GAMES.map((game) => {
    const rating = ratingRows.find((row) => row.game === game);
    const relevant = history.filter((row) => row.game === game && row.rated);
    return {
      game,
      label: GAME_LABELS[game],
      rating: rating?.rating ?? 1000,
      gamesPlayed: rating?.gamesPlayed ?? 0,
      wins: relevant.filter((row) => row.winnerUserId === session.id).length,
      draws: relevant.filter((row) => row.winnerUserId === null).length,
      losses: relevant.filter((row) => row.winnerUserId !== null && row.winnerUserId !== session.id).length,
    };
  });
  return Response.json({ user: user || session, games, preferences: settings || null }, { headers: { "Cache-Control": "no-store" } });
}
