import ExcelJS from "exceljs";
import { config } from "../config";
import { DEFAULT_DURATION_MIN, parseEventStart } from "../calendar";

export type RosterGuest = {
  guestId: string;
  name: string;
  email: string;
  vip: boolean;
  row: number;
};

export type RosterEvent = {
  eventId: string;
  eventName: string;
  venueCapacity: number;
  hostEmail: string;
  reminderGapMinutes: number;
  rsvpWindowMinutes: number;
  // Optional (not in the template): when the event happens, for calendar invites.
  eventStart?: Date;
  eventDurationMinutes?: number;
  eventVenue?: string;
};

export type RosterResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  event: Partial<RosterEvent>;
  guests: RosterGuest[];
  hostEmailValid: boolean;
};

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[a-z0-9-]{2,}$/i;
export function isEmail(v: string): boolean {
  return EMAIL_RE.test(v) && v.length <= 254 && !v.includes("..");
}

const MAX_WINDOW_MINUTES = 7 * 24 * 60;

function norm(h: unknown): string {
  return String(h ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s\-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

// ExcelJS cell values come in several shapes: plain, hyperlink objects (emails!),
// rich text, formulas and dates. Flatten all of them to a trimmed string.
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText))
      return (o.richText as { text: string }[]).map((r) => r.text).join("").trim();
    if ("text" in o && o.text !== undefined) {
      const t = o.text as unknown;
      if (typeof t === "string") return t.trim();
      if (t && typeof t === "object" && Array.isArray((t as { richText?: unknown }).richText))
        return cellText(t);
    }
    if ("result" in o) return cellText(o.result);
    if ("hyperlink" in o) return String(o.hyperlink).replace(/^mailto:/i, "").trim();
    if ("error" in o) return "";
  }
  return String(v).trim();
}

function cleanEmail(raw: string): string {
  return raw.replace(/^mailto:/i, "").replace(/[<>]/g, "").trim().toLowerCase();
}

export function parseVip(raw: string): { value: boolean; recognised: boolean } {
  const v = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "vip", "x", "✓", "✔"].includes(v)) return { value: true, recognised: true };
  if (["no", "n", "false", "0", "", "-", "na", "n/a"].includes(v)) return { value: false, recognised: true };
  return { value: false, recognised: false };
}

function parseNumber(raw: string): number | null {
  if (raw === "") return null;
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

// Accept the names people actually give these sheets ("Guest List", "Event Details", ...).
const SHEET_ALIASES: Record<string, { exact: string[]; prefix: string }> = {
  Guests: { exact: ["guests", "guest", "guest_list", "guestlist", "guests_list", "invitees", "attendees", "rsvps"], prefix: "guest" },
  Event: { exact: ["event", "events", "event_details", "event_info", "event_information", "event_detail"], prefix: "event" },
};

function findSheet(wb: ExcelJS.Workbook, wanted: string): ExcelJS.Worksheet | undefined {
  const a = SHEET_ALIASES[wanted] ?? { exact: [norm(wanted)], prefix: norm(wanted) };
  return wb.worksheets.find((s) => a.exact.includes(norm(s.name))) ?? wb.worksheets.find((s) => norm(s.name).startsWith(a.prefix));
}

type Table = { headers: Map<string, number>; rows: { row: number; cells: Map<string, string> }[] };

function readTable(ws: ExcelJS.Worksheet, known: string[] = []): Table {
  const headers = new Map<string, number>();
  // Header row: the first row (within the first 10) that contains a known column name, so a
  // title row like "Diwali dinner - guest list" above the headers is skipped. If none is
  // recognised, fall back to the first non-empty row (the error then names the missing columns).
  const knownSet = new Set(known.flatMap((f) => ALIASES[f] ?? [f]));
  let headerRow = 0;
  let firstNonEmpty = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    const vals: string[] = [];
    ws.getRow(r).eachCell({ includeEmpty: false }, (c) => vals.push(cellText(c.value)));
    if (!vals.some((v) => v !== "")) continue;
    if (!firstNonEmpty) firstNonEmpty = r;
    if (vals.filter((v) => knownSet.has(norm(v))).length >= Math.min(2, knownSet.size)) {
      headerRow = r;
      break;
    }
  }
  headerRow ||= firstNonEmpty;
  if (!headerRow) return { headers, rows: [] };
  ws.getRow(headerRow).eachCell({ includeEmpty: false }, (c, col) => {
    const key = norm(cellText(c.value));
    if (key && !headers.has(key)) headers.set(key, col);
  });
  const rows: Table["rows"] = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cells = new Map<string, string>();
    let any = false;
    for (const [key, col] of headers) {
      const t = cellText(row.getCell(col).value);
      if (t !== "") any = true;
      cells.set(key, t);
    }
    if (any) rows.push({ row: r, cells });
  }
  return { headers, rows };
}

const ALIASES: Record<string, string[]> = {
  guest_id: ["guest_id", "id", "guestid", "guest"],
  name: ["name", "guest_name", "full_name"],
  email: ["email", "email_address", "e_mail", "mail"],
  vip: ["vip", "is_vip"],
  event_id: ["event_id", "eventid", "id"],
  event_name: ["event_name", "name", "event"],
  venue_capacity: ["venue_capacity", "capacity"],
  host_email: ["host_email", "host", "report_to", "host_email_address"],
  reminder_gap_minutes: ["reminder_gap_minutes", "reminder_gap", "reminder_minutes"],
  rsvp_window_minutes: ["rsvp_window_minutes", "rsvp_window", "window_minutes"],
  // Optional calendar fields.
  event_start: ["event_start", "event_datetime", "event_date_time", "starts_at", "start_time_date"],
  event_date: ["event_date", "date"],
  event_time: ["event_time", "start_time", "time"],
  duration_minutes: ["duration_minutes", "event_duration_minutes", "duration"],
  venue: ["venue", "venue_name", "location", "address"],
};

// An Event sheet written top-to-bottom: field names in column A, values in column B.
function readKeyValue(ws: ExcelJS.Worksheet): Table {
  const headers = new Map<string, number>();
  const cells = new Map<string, string>();
  let first = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 40); r++) {
    const row = ws.getRow(r);
    const key = norm(cellText(row.getCell(1).value));
    if (!key || headers.has(key)) continue;
    headers.set(key, headers.size + 1);
    cells.set(key, cellText(row.getCell(2).value));
    first ||= r;
  }
  return { headers, rows: cells.size ? [{ row: first, cells }] : [] };
}

const CAL_FIELDS = ["event_start", "event_date", "event_time", "duration_minutes", "venue"];

// Optional event date/time/venue. Never blocks an upload: a value we can't read becomes a
// warning and the run simply goes ahead without calendar invites.
function readCalendarFields(get: (f: string) => string, cols: Record<string, string | undefined>, result: RosterResult, warnings: string[]) {
  const parsed = parseEventStart({ start: get("event_start"), date: get("event_date"), time: get("event_time") });
  if (!parsed) return;
  if ("error" in parsed) {
    warnings.push(`${parsed.error} Calendar invites are off until you set the time on the event board.`);
    return;
  }
  if (parsed.start.getTime() < Date.now()) {
    warnings.push("The event date is in the past, so no calendar invites will be sent. You can set the right time on the event board.");
    return;
  }
  result.event.eventStart = parsed.start;
  let dur = DEFAULT_DURATION_MIN;
  if (cols.duration_minutes && get("duration_minutes")) {
    const n = parseNumber(get("duration_minutes"));
    if (n !== null && n >= 15 && n <= 24 * 60) dur = Math.round(n);
    else warnings.push(`duration_minutes "${get("duration_minutes")}" should be between 15 and 1440; using ${DEFAULT_DURATION_MIN}.`);
  }
  result.event.eventDurationMinutes = dur;
  const venue = get("venue").replace(/[\r\n]+/g, ", ").trim().slice(0, 200);
  if (venue) result.event.eventVenue = venue;
}

function resolve(headers: Map<string, number>, field: string): string | undefined {
  for (const a of ALIASES[field] ?? [field]) if (headers.has(a)) return a;
  return undefined;
}

export async function parseRoster(
  data: ArrayBuffer | Uint8Array | Buffer,
  fileName = "upload.xlsx",
): Promise<RosterResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const result: RosterResult = { ok: false, errors, warnings, event: {}, guests: [], hostEmailValid: false };

  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength === 0) {
    errors.push("The file is empty. Upload the filled-in Basil & Brass .xlsx template.");
    return result;
  }
  if (bytes.byteLength > config.maxFileBytes()) {
    errors.push(`The file is too large (${Math.round(bytes.byteLength / 1024)} KB). The limit is ${Math.round(config.maxFileBytes() / 1024)} KB.`);
    return result;
  }
  // .xlsx is a zip archive, which always starts with "PK".
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    const lower = fileName.toLowerCase();
    const kind = lower.endsWith(".csv") ? "a CSV file" : lower.endsWith(".xls") ? "an old .xls file" : "not an Excel .xlsx file";
    errors.push(`This is ${kind}. Upload the guest list as an .xlsx file using the Basil & Brass template (sheets "Guests" and "Event").`);
    return result;
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  } catch {
    errors.push("The file could not be opened as an Excel workbook. It may be corrupted or password-protected. Re-save it as .xlsx and upload again.");
    return result;
  }

  const sheetNames = wb.worksheets.map((s) => `"${s.name}"`).join(", ") || "none";
  const guestsWs = findSheet(wb, "Guests");
  const eventWs = findSheet(wb, "Event");
  if (!guestsWs) errors.push(`Missing sheet "Guests". The workbook has: ${sheetNames}.`);
  if (!eventWs) errors.push(`Missing sheet "Event". The workbook has: ${sheetNames}.`);

  // ---------------- Event sheet ----------------
  if (eventWs) {
    const need = ["event_id", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
    const found = (tb: Table) => need.filter((f) => resolve(tb.headers, f)).length;
    let t = readTable(eventWs, [...need, "event_name"]);
    if (found(t) < need.length) {
      const kv = readKeyValue(eventWs);
      if (found(kv) > found(t)) t = kv;
    }
    const cols: Record<string, string | undefined> = {};
    for (const f of [...need, "event_name", ...CAL_FIELDS]) cols[f] = resolve(t.headers, f);
    const missing = need.filter((f) => !cols[f]);
    if (missing.length) errors.push(`Event sheet is missing column(s): ${missing.join(", ")}.`);

    if (t.rows.length === 0) {
      errors.push("Event sheet has no event details row (row 2 is empty).");
    } else {
      if (t.rows.length > 1) warnings.push(`Event sheet has ${t.rows.length} rows; only the first (row ${t.rows[0].row}) is used.`);
      const r = t.rows[0].cells;
      const get = (f: string) => (cols[f] ? (r.get(cols[f]!) ?? "") : "");

      const eventId = get("event_id").replace(/[\r\n\[\]]/g, "").trim();
      if (cols.event_id && !eventId) errors.push("Event has no event_id. It is needed to label every email, e.g. [EV-01].");
      else if (eventId.length > 40) errors.push("event_id is longer than 40 characters.");
      result.event.eventId = eventId;

      const eventName = get("event_name").replace(/[\r\n]/g, " ").trim();
      if (!cols.event_name || !eventName) warnings.push("Event has no event_name; the event ID will be used in emails instead.");
      result.event.eventName = eventName || eventId;

      const host = cleanEmail(get("host_email"));
      if (cols.host_email && !host) errors.push("Event has no host_email, so there is nobody to send the headcount to.");
      else if (host && !isEmail(host)) errors.push(`Event host_email "${get("host_email")}" is not a valid email address.`);
      else if (host) result.hostEmailValid = true;
      result.event.hostEmail = host;

      const cap = parseNumber(get("venue_capacity"));
      if (cols.venue_capacity) {
        if (cap === null) errors.push(`venue_capacity is missing or not a number ("${get("venue_capacity")}").`);
        else if (!Number.isInteger(cap) || cap <= 0) errors.push(`venue_capacity must be a whole number above 0 (got ${cap}).`);
      }
      result.event.venueCapacity = cap ?? undefined;

      const gap = parseNumber(get("reminder_gap_minutes"));
      if (cols.reminder_gap_minutes) {
        if (gap === null) errors.push(`reminder_gap_minutes is missing or not a number ("${get("reminder_gap_minutes")}").`);
        else if (gap <= 0) errors.push(`reminder_gap_minutes must be above 0 (got ${gap}).`);
      }
      result.event.reminderGapMinutes = gap ?? undefined;

      const win = parseNumber(get("rsvp_window_minutes"));
      if (cols.rsvp_window_minutes) {
        if (win === null) errors.push(`rsvp_window_minutes is missing or not a number ("${get("rsvp_window_minutes")}").`);
        else if (win <= 0) errors.push(`rsvp_window_minutes must be above 0 (got ${win}).`);
        else if (win > MAX_WINDOW_MINUTES) errors.push(`rsvp_window_minutes is ${win}; the longest supported window is 7 days (${MAX_WINDOW_MINUTES}).`);
      }
      result.event.rsvpWindowMinutes = win ?? undefined;

      readCalendarFields(get, cols, result, warnings);

      if (gap && win && gap > 0 && win > 0) {
        if (gap >= win) warnings.push(`reminder_gap_minutes (${gap}) is not shorter than the RSVP window (${win}), so no reminders will be sent before it closes.`);
        else if (gap * 2 >= win) warnings.push(`Only one reminder fits inside the ${win}-minute window with a ${gap}-minute gap.`);
        if (win > 120) warnings.push(`The RSVP window is ${win} minutes; the owner expects the final headcount within 120 minutes of upload.`);
      }
    }
  }

  // ---------------- Guests sheet ----------------
  if (guestsWs) {
    const t = readTable(guestsWs, ["guest_id", "email", "name", "vip"]);
    const idCol = resolve(t.headers, "guest_id");
    const emailCol = resolve(t.headers, "email");
    const nameCol = resolve(t.headers, "name");
    const vipCol = resolve(t.headers, "vip");
    if (!idCol) errors.push('Guests sheet is missing the "guest_id" column.');
    if (!emailCol) errors.push('Guests sheet is missing the "email" column.');
    if (!nameCol) warnings.push('Guests sheet has no "name" column; emails will greet guests generically.');
    if (!vipCol) warnings.push('Guests sheet has no "vip" column; nobody is treated as a VIP.');

    if (idCol && emailCol) {
      if (t.rows.length === 0) errors.push("The guest list is empty: the Guests sheet has no guest rows.");
      if (t.rows.length > config.maxGuests()) errors.push(`The guest list has ${t.rows.length} guests; the limit is ${config.maxGuests()} per upload.`);

      const seenIds = new Map<string, number>();
      const seenEmails = new Map<string, string>();
      for (const { row, cells } of t.rows) {
        const id = (cells.get(idCol) ?? "").replace(/[\r\n|]/g, "").trim();
        const name = nameCol ? (cells.get(nameCol) ?? "").replace(/[\r\n]/g, " ").trim() : "";
        const rawEmail = cells.get(emailCol) ?? "";
        const email = cleanEmail(rawEmail);
        const who = id ? `${id}${name ? ` (${name})` : ""}` : name ? `"${name}"` : "guest";
        if (!id) {
          errors.push(`Guests row ${row}: ${who} has no guest_id.`);
          continue;
        }
        if (seenIds.has(id.toUpperCase())) {
          errors.push(`Guests row ${row}: guest_id ${id} is a duplicate of row ${seenIds.get(id.toUpperCase())}.`);
          continue;
        }
        seenIds.set(id.toUpperCase(), row);
        if (!email) {
          errors.push(`Guests row ${row}: ${who} has no email address.`);
          continue;
        }
        if (!isEmail(email)) {
          errors.push(`Guests row ${row}: ${who} has an invalid email "${rawEmail}".`);
          continue;
        }
        if (seenEmails.has(email)) warnings.push(`Guests row ${row}: ${who} shares the email ${email} with ${seenEmails.get(email)}.`);
        else seenEmails.set(email, id);

        let vip = false;
        if (vipCol) {
          const raw = cells.get(vipCol) ?? "";
          const p = parseVip(raw);
          vip = p.value;
          if (!p.recognised) warnings.push(`Guests row ${row}: VIP value "${raw}" for ${id} was not recognised; treated as not VIP.`);
        }
        result.guests.push({ guestId: id, name, email, vip, row });
      }
      if (t.rows.length > 0 && result.guests.length === 0 && errors.length === 0)
        errors.push("No valid guests were found in the Guests sheet.");
    }
  }

  result.ok = errors.length === 0;
  return result;
}
