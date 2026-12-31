import { eq } from "drizzle-orm";
import { db } from "@/db";
import { preferences } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { DEFAULT_PREFERENCES, sanitizePreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const [settings] = await db.select().from(preferences).where(eq(preferences.userId, user.id)).limit(1);
  return Response.json({ preferences: settings || { ...DEFAULT_PREFERENCES, userId: user.id } }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const input = await readJson(request);
  const safe = sanitizePreferences(input);
  const [settings] = await db.insert(preferences).values({ userId: user.id, ...safe, updatedAt: new Date() })
    .onConflictDoUpdate({ target: preferences.userId, set: { ...safe, updatedAt: new Date() } }).returning();
  return Response.json({ preferences: settings }, { headers: { "Cache-Control": "no-store" } });
}
