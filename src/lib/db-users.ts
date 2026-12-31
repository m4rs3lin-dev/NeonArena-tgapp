import { eq } from "drizzle-orm";
import { db } from "@/db";
import { preferences, ratings, users } from "@/db/schema";
import type { ArenaUser } from "@/lib/auth";
import { GAMES } from "@/lib/games/types";

export async function upsertArenaUser(user: ArenaUser) {
  await db.insert(users).values({
    id: user.id,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    photoUrl: user.photoUrl,
    lastSeenAt: new Date(),
  }).onConflictDoUpdate({
    target: users.id,
    set: { username: user.username, firstName: user.firstName, lastName: user.lastName, photoUrl: user.photoUrl, lastSeenAt: new Date() },
  });
  for (const game of GAMES) {
    await db.insert(ratings).values({ userId: user.id, game, rating: 1000, gamesPlayed: 0, wins: 0, draws: 0, losses: 0 })
      .onConflictDoNothing();
  }
  await db.insert(preferences).values({ userId: user.id })
    .onConflictDoNothing();
}

export async function getUserSummary(id: string) {
  const [user] = await db.select({ id: users.id, username: users.username, firstName: users.firstName, lastName: users.lastName, photoUrl: users.photoUrl })
    .from(users).where(eq(users.id, id)).limit(1);
  return user || { id, username: null, firstName: id.startsWith("bot:") ? "Бот Арены" : "Игрок", lastName: null, photoUrl: null };
}
