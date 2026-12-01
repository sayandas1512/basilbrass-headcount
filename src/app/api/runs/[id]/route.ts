import { getRunView, tickRun, boardUrl } from "@/lib/engine/run";
import { currentAllocation, savings, stats } from "@/lib/insights";
import { json } from "@/lib/http";
import { dietaryLabel } from "@/lib/rsvp/dietary";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    await tickRun(id); // lazy tick: a status check also advances overdue timers
  } catch {
    /* still return what we have */
  }
  const v = await getRunView(id);
  if (!v) return json({ ok: false, error: `No run with id ${id}.` }, 404);
  const alloc = new Map(currentAllocation(v.run, v.guests).map((a) => [a.guestId, a]));
  return json({
    ok: true,
    run_id: v.run.id,
    event_id: v.run.eventId,
    event_name: v.run.eventName,
    status: v.run.status,
    venue_capacity: v.run.venueCapacity,
    host_email: v.run.hostEmail,
    started_at: v.run.startedAt,
    closes_at: v.run.closesAt,
    event_time: v.run.eventStart
      ? { start: v.run.eventStart, duration_minutes: v.run.eventDurationMinutes, venue: v.run.eventVenue, calendar_sequence: v.run.calendarSeq }
      : null,
    closed_at: v.run.closedAt,
    warnings: v.run.warnings,
    stats: stats(v.run, v.guests),
    savings_estimate: savings(v.run, v.guests),
    final_report: v.run.finalReport,
    guests: v.guests.map((g) => ({
      guest_id: g.guestId,
      name: g.name,
      email: g.email,
      vip: g.vip,
      conversation_state: g.state,
      status: alloc.get(g.guestId)?.status,
      count: alloc.get(g.guestId)?.count,
      status_is_final: v.run.status === "closed",
      plus_ones: g.plusOnes,
      dietary: g.dietary.map((d) => ({ requirement: dietaryLabel(d.requirement), count: d.count })),
      ai_summary: g.summary,
      confidence: g.confidence,
      reminders_sent: g.remindersSent,
      clarification_sent: g.clarifySent,
      do_not_email: g.doNotEmail,
      bounced: g.bounced,
    })),
    emails_sent: v.messages.filter((m) => m.direction === "out").map((m) => ({ kind: m.kind, to: m.toAddr, subject: m.subject, status: m.status, at: m.sentAt ?? m.createdAt, ...(m.ics ? { calendar_invite: true } : {}) })),
    links: {
      board: boardUrl(v.run.id),
      report: `${boardUrl(v.run.id).replace("/runs/", "/api/runs/")}/report`,
      calendar: `${boardUrl(v.run.id).replace("/runs/", "/api/runs/")}/calendar`,
    },
  });
}
