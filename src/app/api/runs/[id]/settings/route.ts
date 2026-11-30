import { setPlateCost } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { plate_cost?: number };
  const cost = Number(body.plate_cost);
  if (!Number.isFinite(cost) || cost < 0 || cost > 100000) return json({ ok: false, error: "plate_cost must be between 0 and 100000" }, 400);
  await setPlateCost(id, cost);
  return json({ ok: true, plate_cost: Math.round(cost) });
}
