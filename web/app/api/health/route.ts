import { pool } from "@/lib/db";

// Public on purpose: it only says whether the app can reach the database.
export async function GET() {
  try {
    await pool.query("SELECT 1");
    return Response.json({ status: "ok" });
  } catch (err) {
    console.error("Health check failed:", err);
    return Response.json({ status: "error" }, { status: 503 });
  }
}
