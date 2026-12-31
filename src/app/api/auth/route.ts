import { createDevelopmentUser, createSessionCookie, validateTelegramInitData } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { upsertArenaUser } from "@/lib/db-users";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request);
  let user;
  if (typeof body.initData === "string" && body.initData.length > 0) {
    const token = process.env.BOT_TOKEN;
    if (!token) return jsonError("Авторизация Telegram не настроена на сервере", 503);
    try {
      user = validateTelegramInitData(body.initData, token);
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "Не удалось проверить Telegram initData", 401);
    }
  } else {
    user = createDevelopmentUser(request, body);
    if (!user) return jsonError("Откройте Neon Arena внутри Telegram", 401);
  }

  try {
    await upsertArenaUser(user);
    return Response.json({ user }, { headers: { "Set-Cookie": createSessionCookie(user), "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Arena authentication failed", error);
    return jsonError("Не удалось создать профиль", 500);
  }
}
