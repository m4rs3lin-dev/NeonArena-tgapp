import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { preferences, ratings, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = getSessionUser(request);
  if (!session) return jsonError("Требуется авторизация", 401);
  const [profile] = await db.select({
    id: users.id, username: users.username, firstName: users.firstName,
    lastName: users.lastName, photoUrl: users.photoUrl,
  }).from(users).where(eq(users.id, session.id)).limit(1);
  const user = profile || session;
  const [settings] = await db.select().from(preferences).where(eq(preferences.userId, session.id)).limit(1);
  const userRatings = await db.select({ game: ratings.game, rating: ratings.rating, gamesPlayed: ratings.gamesPlayed, wins: ratings.wins, draws: ratings.draws, losses: ratings.losses })
    .from(ratings).where(eq(ratings.userId, session.id));
  return Response.json({ user, preferences: settings || { ...DEFAULT_PREFERENCES, userId: session.id }, ratings: userRatings }, { headers: { "Cache-Control": "no-store" } });
}
