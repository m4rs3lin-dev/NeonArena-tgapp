import { getSessionUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { shapeMatch, touchMatch } from "@/lib/match-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const { id } = await context.params;
  try {
    const match = await touchMatch(id, user.id);
    if (!match) return jsonError("Партия не найдена", 404);
    return Response.json({ match: await shapeMatch(match, user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Match poll failed", error);
    return jsonError("Не удалось обновить партию", 500);
  }
}
