import { getSessionUser } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { shapeMatch, submitMatchAction } from "@/lib/match-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = getSessionUser(request);
  if (!user) return jsonError("Требуется авторизация", 401);
  const { id } = await context.params;
  const action = await readJson(request);
  try {
    const match = await submitMatchAction(id, user, action);
    return Response.json({ match: await shapeMatch(match, user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Ход не принят", 400);
  }
}
