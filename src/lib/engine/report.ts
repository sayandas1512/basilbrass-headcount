import type { AllocGuest, AllocResult } from "./allocate";
import { dietarySummary, totalHeadcount } from "./allocate";

// Every subject starts with the event tag, e.g. "[EV-01] Final headcount".
export function tag(eventId: string): string {
  return `[${eventId}]`;
}

export const subjects = {
  final: (e: string) => `${tag(e)} Final headcount`,
  escalation: (e: string, guestId: string) => `${tag(e)} ESCALATION [${guestId}]`,
  invite: (e: string, name: string) => `${tag(e)} You're invited: ${name} - please RSVP`,
  reminder: (e: string, name: string, n: number) => `${tag(e)} Reminder${n > 1 ? " " + n : ""}: RSVP for ${name}`,
  clarify: (e: string, name: string) => `${tag(e)} Quick check on your RSVP for ${name}`,
  confirmed: (e: string, name: string) => `${tag(e)} Your seat is confirmed: ${name}`,
  waitlisted: (e: string, name: string) => `${tag(e)} You're on the waitlist: ${name}`,
  promoted: (e: string, name: string) => `${tag(e)} Good news - a seat opened up: ${name}`,
  ack: (e: string, name: string) => `${tag(e)} RSVP received: ${name}`,
  late: (e: string, name: string) => `${tag(e)} RSVP has closed: ${name}`,
  rejected: (e: string) => `${tag(e || "NO-EVENT-ID")} Guest list rejected - nothing was sent`,
  update: (e: string) => `${tag(e)} Headcount update`,
  delivery: (e: string, guestId: string) => `${tag(e)} Delivery problem [${guestId}]`,
  stopped: (e: string) => `${tag(e)} RSVP run stopped`,
  calendar: (e: string, name: string) => `${tag(e)} Calendar invite: ${name}`,
  timeChanged: (e: string, name: string) => `${tag(e)} Time changed: ${name}`,
};

/**
 * The exact report body the brief asks for: one line per guest, in sheet order,
 * "G001 | ATTENDING | 2", then the total including plus-ones, then each dietary count.
 */
export function finalReportText(guests: AllocGuest[], results: AllocResult[]): string {
  const lines = results.map((r) => `${r.guestId} | ${r.status} | ${r.count}`);
  const total = totalHeadcount(results);
  const diet = dietarySummary(guests, results);
  const out = [...lines, "", `TOTAL HEADCOUNT | ${total}`, "", "DIETARY REQUIREMENTS"];
  if (diet.length === 0) out.push("None | 0");
  else for (const d of diet) out.push(`${d.label} | ${d.count}`);
  return out.join("\n");
}

export function finalReportEmailBody(
  eventName: string,
  capacity: number,
  report: string,
  boardUrl: string,
): string {
  return `${report}

--
${eventName} - venue capacity ${capacity}.
Statuses: ATTENDING (count includes plus-ones), DECLINED, WAITLISTED, NO_REPLY.
Live board with every reply and decision: ${boardUrl}
Sent automatically by Basil & Brass headcount. Nothing has been sent to the caterer.`;
}
