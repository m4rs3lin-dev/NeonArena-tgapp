import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("arena_users", {
  id: text("id").primaryKey(),
  username: text("username"),
  firstName: text("first_name").notNull(),
  lastName: text("last_name"),
  photoUrl: text("photo_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
});

export const ratings = pgTable(
  "arena_ratings",
  {
    userId: text("user_id").notNull(),
    game: text("game").notNull(),
    rating: integer("rating").default(1000).notNull(),
    gamesPlayed: integer("games_played").default(0).notNull(),
    wins: integer("wins").default(0).notNull(),
    draws: integer("draws").default(0).notNull(),
    losses: integer("losses").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.game] }), index("arena_ratings_game_rating_idx").on(table.game, table.rating)],
);

export const matches = pgTable(
  "arena_matches",
  {
    id: text("id").primaryKey(),
    game: text("game").notNull(),
    mode: text("mode").notNull(),
    status: text("status").default("waiting").notNull(),
    player1Id: text("player1_id").notNull(),
    player2Id: text("player2_id"),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    moves: jsonb("moves").$type<Array<Record<string, unknown>>>().default([]).notNull(),
    inviteCode: text("invite_code").unique(),
    winnerUserId: text("winner_user_id"),
    result: integer("result"),
    resultReason: text("result_reason"),
    rated: boolean("rated").default(true).notNull(),
    player1SeenAt: timestamp("player1_seen_at", { withTimezone: true }),
    player2SeenAt: timestamp("player2_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("arena_matches_queue_idx").on(table.game, table.status, table.mode, table.createdAt),
    index("arena_matches_player1_idx").on(table.player1Id, table.status),
    index("arena_matches_player2_idx").on(table.player2Id, table.status),
  ],
);

export const preferences = pgTable("arena_preferences", {
  userId: text("user_id").primaryKey(),
  theme: text("theme").default("cyan").notNull(),
  customColor: text("custom_color").default("#51e8ff").notNull(),
  glow: integer("glow").default(65).notNull(),
  boardSkin: text("board_skin").default("neon").notNull(),
  pieceSkin: text("piece_skin").default("classic").notNull(),
  cardBack: text("card_back").default("nebula").notNull(),
  background: text("background").default("void").notNull(),
  sound: boolean("sound").default(true).notNull(),
  haptics: boolean("haptics").default(true).notNull(),
  animations: boolean("animations").default(true).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
