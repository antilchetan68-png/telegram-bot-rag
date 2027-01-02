import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const matches = pgTable("matches", {
  id: uuid("id").primaryKey(),
  roomCode: varchar("room_code", { length: 6 }).notNull(),
  round: integer("round").notNull(),
  whitePlayer: varchar("white_player", { length: 16 }).notNull(),
  blackPlayer: varchar("black_player", { length: 16 }).notNull(),
  winner: varchar("winner", { length: 16 }),
  result: varchar("result", { length: 7 }).notNull(),
  reason: varchar("reason", { length: 40 }).notNull(),
  pgn: text("pgn").notNull(),
  finalFen: text("final_fen").notNull(),
  moveCount: integer("move_count").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const matchMoves = pgTable(
  "match_moves",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    ply: integer("ply").notNull(),
    color: varchar("color", { length: 1 }).notNull(),
    san: varchar("san", { length: 16 }).notNull(),
    fromSquare: varchar("from_square", { length: 2 }).notNull(),
    toSquare: varchar("to_square", { length: 2 }).notNull(),
    promotion: varchar("promotion", { length: 1 }),
    fen: text("fen").notNull(),
    playedAt: timestamp("played_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.matchId, table.ply] })],
);

export type Match = typeof matches.$inferSelect;
export type MatchMove = typeof matchMoves.$inferSelect;
