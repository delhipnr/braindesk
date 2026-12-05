import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Public: coarse status only. Error details stay in the server log.
export async function GET() {
  let database: "healthy" | "unavailable" = "unavailable";
  try {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    await db().query("SELECT 1");
    database = "healthy";
  } catch (error) {
    console.error("Health check failed:", (error as Error).message);
  }
  return Response.json(
    { backend: "healthy", database, checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
