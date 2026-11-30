import { stopRun } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const stopped = await stopRun(id);
  return json({ ok: stopped, status: stopped ? "stopped" : "not_active" }, stopped ? 200 : 409);
}
