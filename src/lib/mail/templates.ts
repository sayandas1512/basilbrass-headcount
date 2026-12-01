import { config } from "../config";
import { makeLinkToken } from "../tokens";
import { subjects } from "../engine/report";
import { dietaryLabel } from "../rsvp/dietary";
import type { DietaryItem } from "../db/schema";
import { buildIcs, calUid, DEFAULT_DURATION_MIN, googleCalendarLink, organizer } from "../calendar";

// ics: an iCalendar invite sent with the email (mail apps show it as an event card).
export type Email = { subject: string; text: string; html: string; ics?: string };

type RunLike = {
  id: string;
  eventId: string;
  eventName: string;
  closesAt: Date;
  eventStart?: Date | null;
  eventDurationMinutes?: number | null;
  eventVenue?: string | null;
  calendarSeq?: number | null;
};
type GuestLike = { id: number; name: string; guestId: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function istTime(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    day: "numeric",
    month: "short",
    hour12: true,
  }).format(d) + " IST";
}

// "Saturday 12 Dec 2026, 7:30 pm IST"
export function eventWhen(d: Date): string {
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d) + " IST"
  );
}

function whenLine(run: RunLike): string {
  if (!run.eventStart) return "";
  return `When: ${eventWhen(run.eventStart)}${run.eventVenue ? `\nWhere: ${run.eventVenue}` : ""}`;
}

function calDetails(run: RunLike) {
  return { start: run.eventStart!, durationMinutes: run.eventDurationMinutes ?? DEFAULT_DURATION_MIN, location: run.eventVenue ?? null };
}

/** The guest's calendar entry for a confirmed seat. Null when the event time isn't known. */
export function guestIcs(run: RunLike, g: GuestLike & { email: string }, party: number, method: "REQUEST" | "CANCEL" = "REQUEST"): string | undefined {
  if (!run.eventStart) return undefined;
  return buildIcs({
    ...calDetails(run),
    uid: calUid(run.id, g.id),
    sequence: run.calendarSeq ?? 0,
    method,
    summary: `${run.eventName} [${run.eventId}]`,
    description: `Your seat is confirmed: a party of ${party}. Organised by Basil & Brass Events. If your plans change, reply to the confirmation email so the seat can go to someone on the waitlist.`,
    organizer: organizer(),
    attendee: { name: g.name, email: g.email },
  });
}

/** The host's calendar entry: the event itself, with a link to the live board. */
export function hostIcs(run: RunLike & { hostEmail: string }, boardUrl: string, method: "REQUEST" | "PUBLISH" = "REQUEST"): string | undefined {
  if (!run.eventStart) return undefined;
  return buildIcs({
    ...calDetails(run),
    uid: calUid(run.id, "host"),
    sequence: run.calendarSeq ?? 0,
    method,
    summary: `${run.eventName} [${run.eventId}]`,
    description: `Basil & Brass is collecting RSVPs. The final headcount comes by email when RSVPs close at ${istTime(run.closesAt)}. Live board: ${boardUrl}`,
    organizer: organizer(),
    attendee: method === "REQUEST" ? { name: "Host", email: run.hostEmail } : null,
    url: boardUrl,
  });
}

function gcalButton(run: RunLike, summary: string, description: string) {
  return { label: "Add to Google Calendar", href: googleCalendarLink({ ...calDetails(run), summary, description }), tone: "plain" as const };
}

function link(run: RunLike, g: GuestLike, action: "yes" | "yes1" | "no" | "form" | "optout") {
  return `${config.appUrl()}/r/${makeLinkToken(run.id, g.id, action)}`;
}

function greet(name: string) {
  const first = name.trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hello,";
}

function wrapHtml(paragraphs: string[], buttons?: { label: string; href: string; tone?: "primary" | "plain" }[], footer?: string) {
  const btn = (b: { label: string; href: string; tone?: string }) =>
    `<a href="${esc(b.href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px;${
      b.tone === "plain" ? "background:#f1ede4;color:#2f3a2f;" : "background:#2f5d3a;color:#ffffff;"
    }">${esc(b.label)}</a>`;
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#faf8f3;font-family:Georgia,'Times New Roman',serif;color:#2b2b2b">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e7e1d4;border-radius:12px;padding:28px">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#a07d3b;margin-bottom:16px">Basil &amp; Brass Events</div>
${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.6;margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("\n")}
${buttons?.length ? `<div style="margin:18px 0 8px">${buttons.map(btn).join("")}</div>` : ""}
${footer ? `<p style="font-size:12px;color:#888;margin-top:22px;line-height:1.5">${footer}</p>` : ""}
</div></body></html>`;
}

function optOutLine(run: RunLike, g: GuestLike) {
  return `Don't want emails about this event? Reply "stop" or open ${link(run, g, "optout")}`;
}
function optOutHtml(run: RunLike, g: GuestLike) {
  return `Don't want emails about this event? Reply "stop" or <a href="${esc(link(run, g, "optout"))}" style="color:#888">unsubscribe</a>.`;
}

const ASK = `Just reply to this email in your own words and tell us:
1. Will you be attending?
2. Are you bringing anyone? (Everyone you bring takes a seat.)
3. Any dietary requirements or allergies, for you or your guests?`;

export function inviteEmail(run: RunLike, g: GuestLike): Email {
  const closes = istTime(run.closesAt);
  const when = whenLine(run);
  const p1 = `${greet(g.name)}\n\nYou're invited to ${run.eventName}, organised by Basil & Brass Events.${when ? `\n\n${when}` : ""}`;
  const p3 = `Prefer a tap? Use the buttons below. RSVPs close at ${closes}.`;
  const buttons = [
    { label: "Yes, just me", href: link(run, g, "yes") },
    { label: "Yes, +1", href: link(run, g, "yes1") },
    { label: "Can't make it", href: link(run, g, "no"), tone: "plain" as const },
    { label: "More details", href: link(run, g, "form"), tone: "plain" as const },
  ];
  const text = `${p1}\n\n${ASK}\n\n${p3}\nYes, just me: ${buttons[0].href}\nYes, +1: ${buttons[1].href}\nCan't make it: ${buttons[2].href}\nMore details (guests, dietary): ${buttons[3].href}\n\n${optOutLine(run, g)}`;
  return { subject: subjects.invite(run.eventId, run.eventName), text, html: wrapHtml([p1, ASK, p3], buttons, optOutHtml(run, g)) };
}

export function reminderEmail(run: RunLike, g: GuestLike, n: number): Email {
  const when = whenLine(run);
  const p1 = `${greet(g.name)}\n\nA gentle reminder: we haven't heard back about ${run.eventName}. RSVPs close at ${istTime(run.closesAt)}.${when ? `\n\n${when}` : ""}`;
  const buttons = [
    { label: "Yes, just me", href: link(run, g, "yes") },
    { label: "Yes, +1", href: link(run, g, "yes1") },
    { label: "Can't make it", href: link(run, g, "no"), tone: "plain" as const },
    { label: "More details", href: link(run, g, "form"), tone: "plain" as const },
  ];
  const text = `${p1}\n\n${ASK}\n\nYes, just me: ${buttons[0].href}\nYes, +1: ${buttons[1].href}\nCan't make it: ${buttons[2].href}\nMore details: ${buttons[3].href}\n\n${optOutLine(run, g)}`;
  return { subject: subjects.reminder(run.eventId, run.eventName, n), text, html: wrapHtml([p1, ASK], buttons, optOutHtml(run, g)) };
}

export function clarifyEmail(run: RunLike, g: GuestLike, theirReply: string, reason: string): Email {
  const quoted = theirReply.trim().slice(0, 300);
  const p1 = `${greet(g.name)}\n\nThank you for your reply about ${run.eventName}. ${reason}`;
  const p2 = `You wrote: "${quoted}"`;
  const p3 = `Could you reply with a clear yes or no, how many people in total (including you), and any dietary requirements? If we can't confirm by ${istTime(run.closesAt)}, we'll have to count you as not attending.`;
  const buttons = [
    { label: "Yes, just me", href: link(run, g, "yes") },
    { label: "Yes, +1", href: link(run, g, "yes1") },
    { label: "Can't make it", href: link(run, g, "no"), tone: "plain" as const },
    { label: "Other / details", href: link(run, g, "form"), tone: "plain" as const },
  ];
  const text = `${p1}\n\n${p2}\n\n${p3}\n\nYes, just me: ${buttons[0].href}\nYes, +1: ${buttons[1].href}\nCan't make it: ${buttons[2].href}\nOther / details: ${buttons[3].href}\n\n${optOutLine(run, g)}`;
  return { subject: subjects.clarify(run.eventId, run.eventName), text, html: wrapHtml([p1, p2, p3], buttons, optOutHtml(run, g)) };
}

function dietLine(d: DietaryItem[]) {
  return d.length ? d.map((x) => `${dietaryLabel(x.requirement)}${x.count > 1 ? ` x${x.count}` : ""}`).join(", ") : "none";
}

export function ackEmail(run: RunLike, g: GuestLike, party: number, dietary: DietaryItem[]): Email {
  const p1 = `${greet(g.name)}\n\nThanks, we've noted that you'd like to attend ${run.eventName} as a party of ${party} (${party === 1 ? "just you" : `you + ${party - 1}`}). Dietary notes: ${dietLine(dietary)}.`;
  const p2 = `Seats are confirmed when RSVPs close at ${istTime(run.closesAt)}, and we'll email you then. If we got anything wrong, just reply to this email.`;
  return { subject: subjects.ack(run.eventId, run.eventName), text: `${p1}\n\n${p2}\n\n${optOutLine(run, g)}`, html: wrapHtml([p1, p2], undefined, optOutHtml(run, g)) };
}

export function confirmedEmail(run: RunLike, g: GuestLike & { email?: string }, party: number, dietary: DietaryItem[]): Email {
  const p1 = `${greet(g.name)}\n\nYour seat${party > 1 ? "s are" : " is"} confirmed for ${run.eventName}: a party of ${party}. Dietary notes passed to the host: ${dietLine(dietary)}.`;
  const p2 = `If your plans change, simply reply to this email so we can offer the seat to someone on the waitlist.`;
  return withGuestCalendar(run, g, party, { subject: subjects.confirmed(run.eventId, run.eventName), text: `${p1}\n\n${p2}`, html: wrapHtml([p1, p2]) }, [p1, p2]);
}

// A confirmed seat goes on the guest's calendar: the .ics invite, a When/Where line and an
// "Add to Google Calendar" button for mail apps that don't show invite cards.
function withGuestCalendar(run: RunLike, g: GuestLike & { email?: string }, party: number, e: Email, paras: string[]): Email {
  if (!run.eventStart || !g.email) return e;
  const when = whenLine(run);
  const note = "It's in the calendar invite attached to this email.";
  const btn = gcalButton(run, `${run.eventName} [${run.eventId}]`, `Seat confirmed: party of ${party}. Basil & Brass Events.`);
  return {
    ...e,
    text: `${e.text}\n\n${when}\n${note}\nAdd to Google Calendar: ${btn.href}`,
    html: wrapHtml([...paras, `${when}\n${note}`], [btn]),
    ics: guestIcs(run, { ...g, email: g.email }, party),
  };
}

export function waitlistedEmail(run: RunLike, g: GuestLike, place: number): Email {
  const p1 = `${greet(g.name)}\n\nThank you for wanting to join ${run.eventName}. The venue is now full, so you are on the waitlist (position ${place}). You do not have a confirmed seat yet.`;
  const p2 = `If a seat opens up we'll email you straight away. If you no longer wish to attend, reply to this email and we'll take you off the list.`;
  return { subject: subjects.waitlisted(run.eventId, run.eventName), text: `${p1}\n\n${p2}`, html: wrapHtml([p1, p2]) };
}

export function promotedEmail(run: RunLike, g: GuestLike & { email?: string }, party: number): Email {
  const p1 = `${greet(g.name)}\n\nA seat has opened up at ${run.eventName}, and your place on the waitlist means it's yours: your party of ${party} is now confirmed.`;
  const p2 = `If you can no longer make it, reply to this email so we can pass the seat on.`;
  return withGuestCalendar(run, g, party, { subject: subjects.promoted(run.eventId, run.eventName), text: `${p1}\n\n${p2}`, html: wrapHtml([p1, p2]) }, [p1, p2]);
}

/**
 * A confirmed guest's calendar entry after the host sets the time on the board: the first
 * invite (time set after seats were confirmed), or the same entry moved (time changed).
 */
export function guestTimeChangedEmail(run: RunLike, g: GuestLike & { email: string }, party: number, changed = true): Email {
  const p1 = changed
    ? `${greet(g.name)}\n\nThe time for ${run.eventName} has changed. Your seat is still confirmed (a party of ${party}).`
    : `${greet(g.name)}\n\nHere is ${run.eventName} for your calendar. Your seat is confirmed (a party of ${party}).`;
  const p2 = changed
    ? `${whenLine(run)}\nThe updated calendar invite is attached; your calendar entry moves automatically if you added the earlier one.`
    : `${whenLine(run)}\nThe calendar invite is attached.`;
  const p3 = "If the new time doesn't work for you, reply to this email so the seat can go to someone on the waitlist.";
  const btn = gcalButton(run, `${run.eventName} [${run.eventId}]`, `Seat confirmed: party of ${party}. Basil & Brass Events.`);
  return {
    subject: changed ? subjects.timeChanged(run.eventId, run.eventName) : subjects.calendar(run.eventId, run.eventName),
    text: `${p1}\n\n${p2}\n\n${p3}\nAdd to Google Calendar: ${btn.href}`,
    html: wrapHtml([p1, p2, p3], [btn]),
    ics: guestIcs(run, g, party),
  };
}

/** The host's own calendar entry, sent when the event time is first known or changes. */
export function hostCalendarEmail(run: RunLike & { hostEmail: string }, boardUrl: string, changed: boolean, guestsUpdated: number | null = null): Email {
  // guestsUpdated: null while RSVPs are open (guests get it at close), else how many confirmed guests were sent it.
  const when = whenLine(run);
  const p1 = changed ? `The time for ${run.eventName} has been changed.\n\n${when}` : `${run.eventName} is in your calendar.\n\n${when}`;
  const p2 =
    guestsUpdated === null
      ? `Guests get it in their calendar only once their seat is confirmed, when RSVPs close at ${istTime(run.closesAt)}. Waitlisted guests get it if a seat opens up.`
      : guestsUpdated === 0
        ? "No guest has a confirmed seat to update."
        : `${guestsUpdated} guest${guestsUpdated === 1 ? " with a confirmed seat has" : "s with confirmed seats have"} been sent the ${changed ? "updated " : ""}calendar invite.`;
  const p3 = `Live board: ${boardUrl}`;
  const btn = gcalButton(run, `${run.eventName} [${run.eventId}]`, `Live board: ${boardUrl}`);
  return {
    subject: changed ? subjects.timeChanged(run.eventId, run.eventName) : subjects.calendar(run.eventId, run.eventName),
    text: `${p1}\n\n${p2}\n\n${p3}\nAdd to Google Calendar: ${btn.href}`,
    html: wrapHtml([p1, p2, p3], [btn]),
    ics: hostIcs(run, boardUrl),
  };
}

export function lateEmail(run: RunLike, g: GuestLike): Email {
  const p1 = `${greet(g.name)}\n\nThank you for your reply. RSVPs for ${run.eventName} closed at ${istTime(run.closesAt)} and the final headcount has gone to the host, so we can't change it automatically. We've passed your message to the host.`;
  return { subject: subjects.late(run.eventId, run.eventName), text: p1, html: wrapHtml([p1]) };
}

// ---------- host emails ----------

export function rejectedEmail(eventId: string, fileName: string, errors: string[], warnings: string[]): Email {
  const p1 = `The guest list "${fileName}" could not be used, so no emails were sent to any guest.`;
  const p2 = `Please fix the following and upload it again:\n${errors.map((e, i) => `${i + 1}. ${e}`).join("\n")}`;
  const p3 = warnings.length ? `Also worth checking:\n${warnings.map((w) => `- ${w}`).join("\n")}` : "";
  const parts = [p1, p2, p3].filter(Boolean);
  return { subject: `${eventId ? `[${eventId}]` : "[NO-EVENT-ID]"} Guest list rejected - nothing was sent`, text: parts.join("\n\n"), html: wrapHtml(parts) };
}

export function escalationEmail(
  run: RunLike & { venueCapacity: number },
  g: GuestLike & { email: string },
  boardUrl: string,
  reason: "no_reply" | "bounced",
): Email {
  const why =
    reason === "bounced"
      ? `Our invitation to this VIP could not be delivered (the email bounced), so they never replied.`
      : `This VIP did not reply before RSVPs closed at ${istTime(run.closesAt)}, despite the invitation and reminders.`;
  const p1 = `VIP ${g.guestId}${g.name ? ` (${g.name}, ${g.email})` : ` (${g.email})`} - no RSVP for ${run.eventName}.`;
  const p2 = `${why} They are NOT counted in the final headcount. This is your call: if you want them included, contact them directly and adjust the order with the caterer.`;
  const p3 = `Live board: ${boardUrl}`;
  return { subject: `[${run.eventId}] ESCALATION [${g.guestId}]`, text: `${p1}\n\n${p2}\n\n${p3}`, html: wrapHtml([p1, p2, p3]) };
}

export function updateEmail(eventId: string, lines: string[], report: string, boardUrl: string): Email {
  const p1 = `There has been a change since the final headcount was sent:\n${lines.map((l) => `- ${l}`).join("\n")}`;
  const p2 = `Updated headcount:\n\n${report}`;
  const p3 = `Live board: ${boardUrl}`;
  return { subject: `[${eventId}] Headcount update`, text: `${p1}\n\n${p2}\n\n${p3}`, html: wrapHtml([p1, p2, p3]) };
}

export function deliveryProblemEmail(eventId: string, g: { guestId: string; name: string; email: string; vip: boolean }, detail: string, boardUrl: string): Email {
  const p1 = `We could not deliver email to ${g.vip ? "VIP " : ""}${g.guestId}${g.name ? ` (${g.name})` : ""} at ${g.email}: ${detail}.`;
  const p2 = `They will be counted as NO_REPLY unless they reach you another way. Live board: ${boardUrl}`;
  return { subject: `[${eventId}] Delivery problem [${g.guestId}]`, text: `${p1}\n\n${p2}`, html: wrapHtml([p1, p2]) };
}

export function stoppedEmail(eventId: string, eventName: string, boardUrl: string): Email {
  const p1 = `The RSVP run for ${eventName} was stopped from the event board. No further emails will be sent to guests, and no final headcount will be produced for this run.`;
  return { subject: `[${eventId}] RSVP run stopped`, text: `${p1}\n\nBoard: ${boardUrl}`, html: wrapHtml([p1, `Board: ${boardUrl}`]) };
}
