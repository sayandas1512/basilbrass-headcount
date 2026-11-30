import { getRunView, tickRun } from "@/lib/engine/run";
import { json } from "@/lib/http";
import { subjects } from "@/lib/engine/report";

export const dynamic = "force-dynamic";

// The final headcount exactly as emailed to the host (text/plain). 409 while RSVPs are open.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    await tickRun(id);
  } catch {}
  const v = await getRunView(id);
  if (!v) return json({ ok: false, error: `No run with id ${id}.` }, 404);
  if (!v.run.finalReport) {
    return json({ ok: false, status: v.run.status, error: v.run.status === "stopped" ? "This run was stopped; there is no final headcount." : "RSVPs are still open.", closes_at: v.run.closesAt }, 409);
  }
  const wantsJson = (req.headers.get("accept") || "").includes("application/json") || new URL(req.url).searchParams.get("format") === "json";
  if (wantsJson) return json({ ok: true, subject: subjects.final(v.run.eventId), report: v.run.finalReport });
  return new Response(v.run.finalReport + "\n", { headers: { "content-type": "text/plain; charset=utf-8", "x-subject": subjects.final(v.run.eventId) } });
}
