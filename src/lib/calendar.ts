// Calendar invites (RFC 5545 iCalendar + RFC 5546 iTIP).
//
// Product rules:
// - Only a CONFIRMED seat goes on a guest's calendar (seat confirmation at close, or a
//   promotion from the waitlist). Invites, reminders and waitlist notices never carry one,
//   because the seat isn't guaranteed yet.
// - The host gets their own calendar entry as soon as the event time is known.
// - Changing the time re-sends the same event (same UID, higher SEQUENCE), so calendars
//   update in place instead of showing a duplicate.
// - Nothing here bypasses the email rules: guest calendar emails go through the same
//   mailGuest gate, so a declined or opted-out guest is never emailed.
//
// Times are written in UTC (…Z), which every calendar app accepts without a VTIMEZONE block.

import { config } from "./config";

export const IST_OFFSET = "+05:30"; // India has no daylight saving, so the offset is fixed.
export const DEFAULT_DURATION_MIN = 180;

export type CalEvent = {
  uid: string;
  sequence: number;
  start: Date;
  durationMinutes: number;
  summary: string;
  description: string;
  location?: string | null;
  organizer: { name: string; email: string };
  attendee?: { name: string; email: string } | null;
  method: "REQUEST" | "PUBLISH" | "CANCEL";
  url?: string | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

export function icsDate(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

// TEXT escaping (RFC 5545 §3.3.11).
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Content lines are folded at 75 octets (not characters), continuing with CRLF + space.
export function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curLen + n > limit) {
      out.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

// Parameter values containing : ; , must be quoted; quotes themselves aren't allowed.
const param = (s: string) => `"${s.replace(/"/g, "'").replace(/[\r\n]/g, " ")}"`;

export function buildIcs(e: CalEvent): string {
  const end = new Date(e.start.getTime() + e.durationMinutes * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Basil & Brass Events//Headcount//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${e.method}`,
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `SEQUENCE:${e.sequence}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(e.start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(e.summary)}`,
    `DESCRIPTION:${icsText(e.description)}`,
    ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
    ...(e.url ? [`URL:${e.url}`] : []),
    `ORGANIZER;CN=${param(e.organizer.name)}:mailto:${e.organizer.email}`,
    ...(e.attendee
      ? [`ATTENDEE;CN=${param(e.attendee.name || e.attendee.email)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${e.attendee.email}`]
      : []),
    `STATUS:${e.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    ...(e.method === "CANCEL"
      ? []
      : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(e.summary)}`, "TRIGGER:-PT2H", "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

// "Add to Google Calendar" link: a fallback for mail apps that don't show the invite card.
export function googleCalendarLink(e: Pick<CalEvent, "start" | "durationMinutes" | "summary" | "description" | "location">): string {
  const end = new Date(e.start.getTime() + e.durationMinutes * 60_000);
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.summary,
    dates: `${icsDate(e.start)}/${icsDate(end)}`,
    details: e.description,
    ...(e.location ? { location: e.location } : {}),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function organizer(): { name: string; email: string } {
  // The organiser must be the address the invite is sent from, or mail apps flag it.
  const email = config.gmailUser() || (config.mailDomain() ? `rsvp@${config.mailDomain()}` : "rsvp@basilbrass.invalid");
  return { name: config.mailFromName(), email };
}

export const calUid = (runId: string, who: "host" | number) => `${runId}-${who}@basilbrass-headcount`;

// ---------------------------------------------------------------- parsing event times

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

/** Wall-clock date/time in India -> the real instant. */
export function istInstant(y: number, mo: number, d: number, h = 0, mi = 0): Date {
  return new Date(`${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}:00${IST_OFFSET}`);
}

/** "2026-12-12T19:30" from an <input type="datetime-local">, read as India time. */
export function fromLocalInput(s: string): Date | null {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const d = istInstant(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return isNaN(d.getTime()) ? null : d;
}

/** The reverse, for pre-filling the board's form. */
export function toLocalInput(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

type DateParts = { y: number; mo: number; d: number };
type TimeParts = { h: number; mi: number };

// Excel date and time cells reach us as ISO strings of a Date whose UTC fields are the
// wall-clock values typed into the sheet (Excel has no time zones). A time-only cell is
// a date on 30 Dec 1899.
export function parseDatePart(raw: string): DateParts | null {
  const s = raw.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return { y: +m[1], mo: +m[2] - 1, d: +m[3] };
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/); // Indian order: day/month/year
  if (m) return { y: +m[3], mo: +m[2] - 1, d: +m[1] };
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i); // 12 Dec 2026
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()] !== undefined) return { y: +m[3], mo: MONTHS[m[2].slice(0, 3).toLowerCase()], d: +m[1] };
  m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i); // Dec 12, 2026
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()] !== undefined) return { y: +m[3], mo: MONTHS[m[1].slice(0, 3).toLowerCase()], d: +m[2] };
  return null;
}

export function parseTimePart(raw: string): TimeParts | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^1899-12-3\dt(\d{2}):(\d{2})/); // Excel time-only cell (lower-cased above)
  if (m) return { h: +m[1], mi: +m[2] };
  m = s.match(/^\d{4}-\d{2}-\d{2}t(\d{2}):(\d{2})/); // a full datetime cell
  if (m) return { h: +m[1], mi: +m[2] };
  m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?:\s*ist)?$/);
  if (!m) return null;
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  const ap = m[3]?.replace(/\./g, "");
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (!ap && !m[2]) return null; // a bare "7" is ambiguous
  if (h > 23 || mi > 59) return null;
  return { h, mi };
}

/**
 * Combine optional date / time / datetime cells into one instant (India time).
 * Returns null when nothing was given, or an error message when something was given but
 * can't be read.
 */
export function parseEventStart(cells: { date?: string; time?: string; start?: string }): { start: Date } | { error: string } | null {
  const dateRaw = cells.start || cells.date || "";
  if (!dateRaw && !cells.time) return null;
  if (!dateRaw) return { error: `event_time "${cells.time}" was given without an event_date.` };
  // The time comes from its own column, else from the same cell ("2026-12-12 19:30",
  // "12 Dec 2026 7:30 pm", or an Excel datetime cell). Midnight from a date-only cell = no time.
  let datePart = dateRaw;
  let timeStr = cells.time ?? "";
  if (!timeStr) {
    const iso = dateRaw.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/);
    if (iso) {
      if (!(iso[1] === "00" && iso[2] === "00")) timeStr = `${iso[1]}:${iso[2]}`;
    } else {
      const t = dateRaw.match(/^(.*?)[\s,]+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?(?:\s*ist)?)$/i);
      if (t && parseDatePart(t[1]) && parseTimePart(t[2])) {
        datePart = t[1];
        timeStr = t[2];
      }
    }
  }
  const dp = parseDatePart(datePart);
  if (!dp) return { error: `event_date "${dateRaw}" could not be read. Use a date like 2026-12-12 or 12 Dec 2026.` };
  if (!timeStr) return { error: `event_date "${dateRaw}" has no start time. Add an event_time column (e.g. 19:30).` };
  const tp = parseTimePart(timeStr);
  if (!tp) return { error: `event_time "${timeStr}" could not be read. Use a time like 19:30 or 7:30 pm.` };
  const start = istInstant(dp.y, dp.mo, dp.d, tp.h, tp.mi);
  if (isNaN(start.getTime())) return { error: `event_date "${dateRaw}" is not a real date.` };
  // Reject impossible dates like 31 Feb that JS silently rolls over.
  const check = new Date(start.getTime() + 330 * 60_000);
  if (check.getUTCMonth() !== dp.mo || check.getUTCDate() !== dp.d) return { error: `event_date "${dateRaw}" is not a real date.` };
  return { start };
}
