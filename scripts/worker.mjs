// Scheduled checks, independent of any browser. `--once` runs a single pass.
import pg from "pg";
import { evaluateMilestones, refreshDiscoveryTasks, today } from "../lib/rules.mjs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
pool.on("error", (e) => console.error(e.message));
async function pass() {
  try {
    const created = await evaluateMilestones(pool);
    await refreshDiscoveryTasks(pool);
    if (created) console.log(`${today()}: created ${created} review task(s)`);
  } catch (error) {
    console.error("Worker pass failed:", error.message);
  }
}
await pass();
if (process.argv.includes("--once")) await pool.end();
else setInterval(pass, 60_000);
