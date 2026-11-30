import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { guests } from "@/lib/db/schema";
import { handleReply } from "@/lib/engine/run";
import { readLinkToken } from "@/lib/tokens";
import { interpretReply, type Interpretation } from "@/lib/rsvp/interpret";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// One-tap RSVP form submission. Links in emails open a confirm page first (GET),
// because mail scanners pre-open links; only this POST records anything.
export async function POST(req: Request) {
  const form = await req.formData();
  const token = String(form.get("t") ?? "");
  const parsed = readLinkToken(token);
  const back = (q: string) => Response.redirect(`${config.appUrl()}/r/${encodeURIComponent(token)}?${q}`, 303);
  if (!parsed) return back("done=invalid");

  const db = await getDb();
  const [g] = await db.select().from(guests).where(eq(guests.id, parsed.guestPk));
  if (!g || g.runId !== parsed.runId) return back("done=invalid");

  const choice = String(form.get("choice") ?? parsed.action);
  const plus = Math.max(0, Math.min(20, Math.floor(Number(form.get("plus_ones") ?? 0)) || 0));
  const notes = String(form.get("notes") ?? "").slice(0, 1000).trim();

  let interp: Interpretation;
  let text: string;
  if (choice === "optout") {
    text = "[tapped: unsubscribe]";
    interp = { intent: "opt_out", plusOnes: 0, dietary: [], confidence: 1, summary: "Unsubscribed via link", source: "button", flags: [] };
  } else if (choice === "no") {
    text = "[tapped: can't make it]";
    interp = { intent: "no", plusOnes: 0, dietary: [], confidence: 1, summary: "Declined via button", source: "button", flags: [] };
  } else {
    const p = choice === "yes1" ? Math.max(1, plus) : plus;
    text = `[tapped: attending, party of ${1 + p}]${notes ? ` Notes: ${notes}` : ""}`;
    // Free-text dietary notes still go through the interpreter, but the headcount comes from the form.
    const diet = notes ? await interpretReply(`Yes, I'm coming with ${p} guest(s). ${notes}`, g.name) : null;
    interp = {
      intent: "yes",
      plusOnes: p,
      dietary: diet?.intent === "yes" ? diet.dietary : [],
      confidence: 1,
      summary: `Attending via form, party of ${1 + p}${notes ? `; notes: ${notes.slice(0, 120)}` : ""}`,
      source: choice === "form" ? "form" : "button",
      flags: [],
    };
  }
  const res = await handleReply({ runId: g.runId, guestPk: g.id, text, source: interp.source, interpretation: interp, inboundRef: `tap-${g.id}-${Date.now()}` });
  return back(`done=${encodeURIComponent(res.outcome)}`);
}
