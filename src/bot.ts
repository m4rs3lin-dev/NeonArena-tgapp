import "dotenv/config";
import { Bot, InlineKeyboard } from "grammy";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is required to run the Neon Arena bot");
const appUrl = process.env.APP_URL || "";
if (!appUrl.startsWith("https://")) throw new Error("APP_URL must be an HTTPS URL for the Telegram Mini App");
const botUsername = process.env.BOT_USERNAME?.replace(/^@/, "");
const webAppName = process.env.TELEGRAM_WEBAPP_SHORT_NAME || "arena";
const bot = new Bot(token);

function openButton(startParam?: string) {
  if (startParam && botUsername) {
    const deepLink = `https://t.me/${botUsername}/${encodeURIComponent(webAppName)}?startapp=${encodeURIComponent(startParam)}`;
    return new InlineKeyboard().url("⚡ Открыть приглашение", deepLink);
  }
  if (startParam) return new InlineKeyboard().webApp("⚡ Открыть Neon Arena", `${appUrl}/?invite=${encodeURIComponent(startParam.replace(/^match_/, ""))}`);
  return new InlineKeyboard().webApp("⚡ Открыть Neon Arena", appUrl);
}

bot.command("start", async (ctx) => {
  const payload = ctx.match.trim();
  const invite = /^match_[a-zA-Z0-9_-]{4,40}$/.test(payload) ? payload : undefined;
  const text = invite
    ? "Вас ждут на арене! Откройте приглашение и присоединяйтесь к партии."
    : "Добро пожаловать в Neon Arena — шахматы, шашки, дурак и 21. Выбирайте игру, повышайте рейтинг и зовите друзей. Без ставок и платных фишек.";
  await ctx.reply(text, { reply_markup: openButton(invite) });
});

bot.catch((error) => console.error("Neon Arena bot error", error.error));
await bot.start();
