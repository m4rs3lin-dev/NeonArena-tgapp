export const GAMES = ["chess", "checkers", "durak", "twentyone"] as const;
export type GameId = (typeof GAMES)[number];
export type MatchMode = "ranked" | "friend" | "training";
export type MatchStatus = "waiting" | "active" | "finished";

export const GAME_LABELS: Record<GameId, string> = {
  chess: "Шахматы",
  checkers: "Шашки",
  durak: "Дурак",
  twentyone: "21",
};

export function isGameId(value: unknown): value is GameId {
  return typeof value === "string" && (GAMES as readonly string[]).includes(value);
}
