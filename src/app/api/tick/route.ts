import { tickAll, tickRun } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called by QStash (exact per-run timers + 5-minute sweep) and the daily Vercel cron.
// Ticking is idempotent and time-based, so an extra call can never send anything early.
async function handle(req: Request) {
  const runId = new URL(req.url).searchParams.get("run");
  if (runId) {
    const r = await tickRun(runId);
    // Sweep everything else too: cheap, and it catches any run whose own timer was lost.
    const all = await tickAll();
    return json({ ok: true, run: runId, ...r, sweep: all.ticked });
  }
  return json({ ok: true, ...(await tickAll()) });
}

export async function POST(req: Request) {
  return handle(req);
}
export async function GET(req: Request) {
  return handle(req);
}
