import { db } from "@/db";
import { matchMoves, matches } from "@/db/schema";
import { desc } from "drizzle-orm";
import { Chess } from "chess.js";

export const dynamic = "force-dynamic";

type IncomingMove = {
  ply?: unknown;
  color?: unknown;
  san?: unknown;
  from?: unknown;
  to?: unknown;
  promotion?: unknown;
  fen?: unknown;
  playedAt?: unknown;
};

type IncomingMatch = {
  id?: unknown;
  roomCode?: unknown;
  round?: unknown;
  whitePlayer?: unknown;
  blackPlayer?: unknown;
  winner?: unknown;
  result?: unknown;
  reason?: unknown;
  pgn?: unknown;
  finalFen?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
  moves?: unknown;
};

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length > 0 && value.length <= max ? value : null;

export async function GET() {
  if (!db) {
    return Response.json({ matches: [], archive: false });
  }
  try {
    const recent = await db
      .select({
        id: matches.id,
        roomCode: matches.roomCode,
        round: matches.round,
        whitePlayer: matches.whitePlayer,
        blackPlayer: matches.blackPlayer,
        winner: matches.winner,
        result: matches.result,
        reason: matches.reason,
        moveCount: matches.moveCount,
        endedAt: matches.endedAt,
      })
      .from(matches)
      .orderBy(desc(matches.endedAt))
      .limit(12);
    return Response.json({ matches: recent });
  } catch (error) {
    console.error("Could not load recent matches", error);
    return Response.json({ error: "Match archive unavailable" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!db) {
    // No archive configured: accept and ignore so results never block gameplay.
    return Response.json({ ok: true, archived: false });
  }
  const configuredSecret = process.env.MATCH_INTERNAL_SECRET;
  if (!configuredSecret || request.headers.get("x-match-secret") !== configuredSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as IncomingMatch;
    const id = text(body.id, 36);
    const roomCode = text(body.roomCode, 6);
    const whitePlayer = text(body.whitePlayer, 16);
    const blackPlayer = text(body.blackPlayer, 16);
    const result = text(body.result, 7);
    const reason = text(body.reason, 40);
    const pgn = typeof body.pgn === "string" ? body.pgn.slice(0, 30000) : "";
    const finalFen = text(body.finalFen, 100);
    const round = Number(body.round);
    const startedAt = new Date(String(body.startedAt));
    const endedAt = new Date(String(body.endedAt));
    const winner = body.winner === null ? null : text(body.winner, 16);

    if (
      !id || !/^[0-9a-f-]{36}$/i.test(id) || !roomCode || !/^[A-Z2-9]{6}$/.test(roomCode) ||
      !whitePlayer || !blackPlayer || !result || !["1-0", "0-1", "1/2-1/2"].includes(result) ||
      !reason || !finalFen || !Number.isInteger(round) || round < 1 ||
      Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime()) ||
      !Array.isArray(body.moves) || body.moves.length > 500
    ) {
      return Response.json({ error: "Invalid match payload" }, { status: 400 });
    }

    const chess = new Chess();
    const moves = (body.moves as IncomingMove[]).map((move, index) => {
      const san = text(move.san, 16);
      const from = text(move.from, 2);
      const to = text(move.to, 2);
      const fen = text(move.fen, 100);
      const playedAt = new Date(String(move.playedAt));
      if (!san || !from || !to || !fen || Number(move.ply) !== index + 1 || Number.isNaN(playedAt.getTime())) {
        throw new Error("Invalid move payload");
      }
      chess.move({ from, to, promotion: typeof move.promotion === "string" ? move.promotion : undefined });
      if (chess.fen() !== fen || chess.history().at(-1) !== san) {
        throw new Error("Move archive failed chess validation");
      }
      return {
        matchId: id,
        ply: index + 1,
        color: chess.history({ verbose: true }).at(-1)?.color === "w" ? "w" : "b",
        san,
        fromSquare: from,
        toSquare: to,
        promotion: typeof move.promotion === "string" ? move.promotion.slice(0, 1) : null,
        fen,
        playedAt,
      };
    });

    if (chess.fen() !== finalFen) {
      return Response.json({ error: "Final position does not match moves" }, { status: 400 });
    }

    await db.transaction(async (tx) => {
      await tx.insert(matches).values({
        id, roomCode, round, whitePlayer, blackPlayer, winner, result, reason, pgn,
        finalFen, moveCount: moves.length, startedAt, endedAt,
      }).onConflictDoNothing();
      if (moves.length) await tx.insert(matchMoves).values(moves).onConflictDoNothing();
    });

    return Response.json({ ok: true, id });
  } catch (error) {
    console.error("Could not archive match", error);
    return Response.json({ error: "Invalid or unplayable match archive" }, { status: 400 });
  }
}
