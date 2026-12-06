// Scheduled checks, independent of any browser. `--once` runs a single pass.
import pg from "pg";
import { runDueProfiles } from "../lib/orch.mjs";
import { createStreamer } from "../lib/stream.mjs";
import { evaluateMilestones, refreshDiscoveryTasks, today } from "../lib/rules.mjs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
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
let fetching = false;
async function fetchPass() { // orchestrator profiles, on their own timer so a long fetch never blocks the checks above
  if (fetching) return;
  fetching = true;
  try { await runDueProfiles(pool); } catch (error) { console.error("Fetch pass failed:", error.message); } finally { fetching = false; }
}
await pool.query("UPDATE fetch_profile SET running=false").catch(() => {}); // nothing survives a restart
const streamer = createStreamer(pool);
async function streamPass() { try { await streamer.tick(); } catch (error) { console.error("Stream pass failed:", error.message); } }
process.on("exit", () => streamer.stopAll());
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { streamer.stopAll(); process.exit(0); });
await pass();
if (process.argv.includes("--once")) { await fetchPass(); await pool.end(); }
else { setInterval(pass, 60_000); setInterval(fetchPass, 10_000); fetchPass(); setInterval(streamPass, 10_000); streamPass(); }
