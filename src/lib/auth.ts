import { createHmac, timingSafeEqual } from "node:crypto";

export type ArenaUser = {
  id: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  photoUrl: string | null;
};

export const SESSION_COOKIE = "neon_arena_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const INIT_DATA_MAX_AGE = 60 * 60;

type SessionPayload = ArenaUser & { exp: number };

export function validateTelegramInitData(
  rawInitData: string,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxAgeSeconds = INIT_DATA_MAX_AGE,
): ArenaUser {
  if (!rawInitData || !botToken) throw new Error("Telegram initData и BOT_TOKEN обязательны");
  const params = new URLSearchParams(rawInitData);
  const entries = [...params.entries()];
  const keys = new Set<string>();
  for (const [key] of entries) {
    if (keys.has(key)) throw new Error("Повторяющееся поле initData");
    keys.add(key);
  }

  const receivedHash = params.get("hash");
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) {
    throw new Error("Некорректная подпись initData");
  }
  const checkString = entries
    .filter(([key]) => key !== "hash")
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedHash = createHmac("sha256", secretKey).update(checkString).digest();
  const suppliedHash = Buffer.from(receivedHash, "hex");
  if (suppliedHash.length !== expectedHash.length || !timingSafeEqual(suppliedHash, expectedHash)) {
    throw new Error("Подпись Telegram не совпадает");
  }

  const authDateValue = params.get("auth_date");
  if (!authDateValue || !/^\d{1,15}$/.test(authDateValue)) throw new Error("Некорректный auth_date");
  const authDate = Number(authDateValue);
  if (authDate > nowSeconds + 30) throw new Error("Время авторизации из будущего");
  if (nowSeconds - authDate > maxAgeSeconds) throw new Error("Данные Telegram устарели");

  const rawUser = params.get("user");
  if (!rawUser) throw new Error("В initData отсутствует пользователь");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawUser);
  } catch {
    throw new Error("Некорректный объект пользователя Telegram");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Некорректный объект пользователя Telegram");
  const user = parsed as Record<string, unknown>;
  if ((typeof user.id !== "number" && typeof user.id !== "string") || !/^\d{1,20}$/.test(String(user.id))) {
    throw new Error("Некорректный ID пользователя Telegram");
  }
  return {
    id: String(user.id),
    username: typeof user.username === "string" ? user.username.slice(0, 64) : null,
    firstName: typeof user.first_name === "string" ? user.first_name.slice(0, 80) : "Игрок",
    lastName: typeof user.last_name === "string" ? user.last_name.slice(0, 80) : null,
    photoUrl: typeof user.photo_url === "string" ? user.photo_url.slice(0, 500) : null,
  };
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.BOT_TOKEN;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET обязателен в production");
  return "neon-arena-development-session-secret-only";
}

function signSession(encodedPayload: string): Buffer {
  return createHmac("sha256", sessionSecret()).update(encodedPayload).digest();
}

export function createSessionCookie(user: ArenaUser, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload: SessionPayload = { ...user, exp: nowSeconds + SESSION_SECONDS };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signSession(encoded).toString("base64url");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encoded}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`;
}

export function clearSessionCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function getSessionUser(request: Request, nowSeconds = Math.floor(Date.now() / 1000)): ArenaUser | null {
  const cookieHeader = request.headers.get("cookie") || "";
  const rawCookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!rawCookie) return null;
  const token = rawCookie.slice(SESSION_COOKIE.length + 1);
  const separator = token.lastIndexOf(".");
  if (separator < 1) return null;
  const encoded = token.slice(0, separator);
  let supplied: Buffer;
  try {
    supplied = Buffer.from(token.slice(separator + 1), "base64url");
  } catch {
    return null;
  }
  const expected = signSession(encoded);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.id || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) return null;
    return {
      id: String(payload.id),
      username: payload.username ?? null,
      firstName: payload.firstName || "Игрок",
      lastName: payload.lastName ?? null,
      photoUrl: payload.photoUrl ?? null,
    };
  } catch {
    return null;
  }
}

export function createDevelopmentUser(request: Request, body: unknown): ArenaUser | null {
  if (process.env.NODE_ENV === "production" || process.env.ENABLE_DEV_AUTH !== "true") return null;
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (record.development !== true) return null;
  const headerId = request.headers.get("x-dev-user-id");
  const id = (typeof record.devId === "string" ? record.devId : headerId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  if (!id) return null;
  return {
    id: `dev:${id}`,
    username: `pilot_${id.slice(-8)}`,
    firstName: "Игрок",
    lastName: "Арены",
    photoUrl: null,
  };
}
