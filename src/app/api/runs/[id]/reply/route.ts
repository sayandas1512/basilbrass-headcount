import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { guests } from "@/lib/db/schema";
import { handleReply } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Test harness: feed a reply in a guest's own words without sending an email,
 * e.g. {"guest_id":"G001","text":"Yes, bringing my wife"}. Goes through the exact
 * same interpretation and rules as a real emailed reply, and is labelled "simulated" in the log.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let body: { guest_id?: string; guestId?: string; text?: string; reply?: string };
  try {
    body = await req.json();
  } catch {
    const f = await req.formData().catch(() => null);
    body = f ? { guest_id: String(f.get("guest_id") ?? ""), text: String(f.get("text") ?? "") } : {};
  }
  const guestId = (body.guest_id ?? body.guestId ?? "").trim();
  const text = body.text ?? body.reply ?? "";
  if (!guestId) return json({ ok: false, error: "guest_id is required" }, 400);
  if (typeof text !== "string") return json({ ok: false, error: "text must be a string" }, 400);
  const db = await getDb();
  const [g] = await db.select().from(guests).where(and(eq(guests.runId, id), eq(guests.guestId, guestId)));
  if (!g) return json({ ok: false, error: `No guest ${guestId} in run ${id}.` }, 404);
  const res = await handleReply({ runId: id, guestPk: g.id, text, source: "email", fromAddr: g.email, subject: "(simulated reply from the board)", inboundRef: `sim-${Date.now()}-${g.id}` });
  return json({ ok: true, guest_id: guestId, outcome: res.outcome, interpretation: res.interpretation });
}
