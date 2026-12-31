import type { GameId, MatchMode, MatchStatus } from "@/lib/games/types";

export type PlayerSummary = {
  id: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  photoUrl: string | null;
};

export type MatchView = {
  id: string;
  game: GameId;
  gameLabel: string;
  mode: MatchMode;
  status: MatchStatus;
  seat: number;
  players: [PlayerSummary | null, PlayerSummary | null];
  opponent: PlayerSummary | null;
  inviteCode: string | null;
  inviteUrl: string | null;
  rated: boolean;
  winnerUserId: string | null;
  resultReason: string | null;
  createdAt: string;
  finishedAt: string | null;
  moves: Array<Record<string, unknown>>;
  state: Record<string, any>;
};

export type UserRating = { game: GameId; rating: number; gamesPlayed: number; wins: number; draws: number; losses: number };

export type ArenaPreferences = {
  theme: string;
  customColor: string;
  glow: number;
  boardSkin: string;
  pieceSkin: string;
  cardBack: string;
  background: string;
  sound: boolean;
  haptics: boolean;
  animations: boolean;
};

export type ArenaSession = {
  user: PlayerSummary;
  preferences: ArenaPreferences;
  ratings: UserRating[];
};
