import { closeNow, getRunView } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

// Host action: close RSVPs early and send the final headcount now.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await closeNow(id);
  const v = await getRunView(id);
  if (!v) return json({ ok: false, error: "not found" }, 404);
  return json({ ok: v.run.status === "closed", status: v.run.status, final_report: v.run.finalReport });
}
