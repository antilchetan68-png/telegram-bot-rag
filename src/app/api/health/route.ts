import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!db) {
    // Live rooms and matchmaking are unaffected; only the archive is disabled.
    return Response.json({ ok: true, database: false });
  }
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, database: true });
  } catch {
    return Response.json({ ok: false, database: true }, { status: 500 });
  }
}
