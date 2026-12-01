import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { runs } from "@/lib/db/schema";
import { boardUrl, setEventTime } from "@/lib/engine/run";
import { hostIcs } from "@/lib/mail/templates";
import { DEFAULT_DURATION_MIN, fromLocalInput } from "@/lib/calendar";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

// GET: the event as an .ics file the host can import anywhere.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, id));
  if (!run) return json({ ok: false, error: "Run not found." }, 404);
  const ics = hostIcs(run, boardUrl(run.id), "PUBLISH");
  if (!ics) return json({ ok: false, error: "No event time set yet. POST { start, duration_minutes, venue } to set it." }, 404);
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${run.eventId.replace(/[^A-Za-z0-9_-]/g, "_")}.ics"`,
    },
  });
}

// POST { start: "2026-12-12T19:30" (India time) or ISO with offset, duration_minutes?, venue? }
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { start?: unknown; duration_minutes?: unknown; venue?: unknown } | null;
  if (!body || typeof body !== "object") return json({ ok: false, error: "Send JSON: { start, duration_minutes, venue }." }, 400);
  const raw = typeof body.start === "string" ? body.start.trim() : "";
  // A plain local time is India time; anything with Z or an offset is taken as given.
  const start = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? new Date(raw) : fromLocalInput(raw);
  if (!start || isNaN(start.getTime())) return json({ ok: false, error: 'start must be a date and time, e.g. "2026-12-12T19:30" (India time).' }, 400);
  const duration = body.duration_minutes === undefined || body.duration_minutes === "" ? DEFAULT_DURATION_MIN : Number(body.duration_minutes);
  const venue = typeof body.venue === "string" ? body.venue : null;
  const res = await setEventTime(id, { start, durationMinutes: duration, venue });
  if (!res.ok) return json({ ok: false, error: res.error }, res.status);
  return json({ ...res, start: start.toISOString() });
}
