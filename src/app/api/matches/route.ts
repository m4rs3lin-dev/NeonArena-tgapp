import { getSessionUser } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { createOrJoinMatch, findCurrentMatch, shapeMatch, touchMatch } from "@/lib/match-service";
import { isGameId, type MatchMode } from "@/lib/games/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  try {
    if (id) {
      const match = await touchMatch(id, user.id);
      if (!match) return jsonError("Партия не найдена", 404);
      return Response.json({ match: await shapeMatch(match, user.id) }, { headers: { "Cache-Control": "no-store" } });
    }
    const match = await findCurrentMatch(user.id);
    if (!match) return Response.json({ match: null }, { headers: { "Cache-Control": "no-store" } });
    const fresh = match.status === "active" ? await touchMatch(match.id, user.id) : match;
    return Response.json({ match: fresh ? await shapeMatch(fresh, user.id) : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Match read failed", error);
    return jsonError("Не удалось загрузить партию", 500);
  }
}

export async function DELETE(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Укажите партию для отмены");
  try {
    const { db } = await import("@/db");
    const { matches } = await import("@/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const deleted = await db.delete(matches).where(and(eq(matches.id, id), eq(matches.player1Id, user.id), eq(matches.status, "waiting"))).returning({ id: matches.id });
    if (!deleted.length) return jsonError("Ожидающая партия не найдена", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Match cancellation failed", error);
    return jsonError("Не удалось отменить поиск", 500);
  }
}

export async function POST(request: Request) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const body = await readJson(request);
  const inviteCode = typeof body.inviteCode === "string" ? body.inviteCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) : undefined;
  const game = isGameId(body.game) ? body.game : null;
  const mode = body.mode === "friend" || body.mode === "training" ? body.mode : "ranked";
  if (!inviteCode && !game) return jsonError("Выберите игру");
  if (mode !== "ranked" && mode !== "friend" && mode !== "training") return jsonError("Неизвестный режим");
  const timeControl = typeof body.timeControl === "string" && ["3+2", "5+0", "10+0"].includes(body.timeControl) ? body.timeControl : "5+0";
  try {
    const match = await createOrJoinMatch(user, game || "chess", inviteCode ? "friend" : mode as MatchMode, timeControl, inviteCode);
    if (!match) return jsonError("Не удалось создать партию", 500);
    return Response.json({ match }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Не удалось создать партию", 400);
  }
}
