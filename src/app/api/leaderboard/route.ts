import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ratings, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { isGameId } from "@/lib/games/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const query = new URL(request.url).searchParams.get("game");
  const game = isGameId(query) ? query : "chess";
  const rows = await db.select({
    userId: ratings.userId,
    rating: ratings.rating,
    gamesPlayed: ratings.gamesPlayed,
    wins: ratings.wins,
    draws: ratings.draws,
    losses: ratings.losses,
    firstName: users.firstName,
    lastName: users.lastName,
    username: users.username,
    photoUrl: users.photoUrl,
  }).from(ratings).innerJoin(users, eq(ratings.userId, users.id))
    .where(eq(ratings.game, game))
    .orderBy(desc(ratings.rating), desc(ratings.wins), desc(ratings.gamesPlayed)).limit(50);
  return Response.json({ game, rows: rows.map((row, index) => ({ ...row, place: index + 1, name: [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "Игрок" })) }, { headers: { "Cache-Control": "no-store" } });
}
