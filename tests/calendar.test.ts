import { describe, it, expect, beforeAll } from "vitest";
import ExcelJS from "exceljs";
import { buildIcs, fold, googleCalendarLink, icsText, parseEventStart, fromLocalInput, toLocalInput, calUid } from "@/lib/calendar";
import { parseRoster } from "@/lib/roster/parse";
import { startRun, handleReply, tickRun, getRunView, setEventTime, stopRun } from "@/lib/engine/run";
import { subjects } from "@/lib/engine/report";
import { makeXlsx } from "./fixtures";
import type { Run } from "@/lib/db/schema";

const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
const ist = (s: string) => new Date(`${s}+05:30`);

describe("iCalendar output", () => {
  const ics = buildIcs({
    uid: "abc-1@basilbrass-headcount",
    sequence: 2,
    start: ist("2027-01-15T19:30:00"),
    durationMinutes: 180,
    summary: "Diwali Dinner, Pune; [EV-01]",
    description: "Line one\nLine two, with a comma; and a semicolon \\ backslash. ".repeat(3),
    location: "JW Marriott, Senapati Bapat Road",
    organizer: { name: "Basil & Brass Events", email: "events@gmail.com" },
    attendee: { name: "Asha Rao", email: "asha@example.com" },
    method: "REQUEST",
  });

  it("uses CRLF line endings and folds every line at 75 octets", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
  });

  it("writes times in UTC from India time", () => {
    expect(ics).toContain("DTSTART:20270115T140000Z");
    expect(ics).toContain("DTEND:20270115T170000Z");
  });

  it("carries the iTIP fields calendars need to update in place", () => {
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("METHOD:REQUEST");
    expect(unfolded).toContain("UID:abc-1@basilbrass-headcount");
    expect(unfolded).toContain("SEQUENCE:2");
    expect(unfolded).toContain('ORGANIZER;CN="Basil & Brass Events":mailto:events@gmail.com');
    expect(unfolded).toContain("PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:asha@example.com");
    expect(unfolded).toContain("SUMMARY:Diwali Dinner\\, Pune\\; [EV-01]");
    expect(unfolded).toContain("LOCATION:JW Marriott\\, Senapati Bapat Road");
    expect(unfolded).toContain("Line one\\nLine two");
  });

  it("escapes text and folds multi-byte characters without splitting them", () => {
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const long = "DESCRIPTION:" + "₹ नमस्ते ".repeat(20);
    const folded = fold(long);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l, "utf8")).toBeLessThanOrEqual(75);
  });

  it("builds an Add to Google Calendar link", () => {
    const url = new URL(googleCalendarLink({ start: ist("2027-01-15T19:30:00"), durationMinutes: 60, summary: "X", description: "Y", location: "Z" }));
    expect(url.searchParams.get("dates")).toBe("20270115T140000Z/20270115T150000Z");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
  });

  it("gives every party a stable UID", () => {
    expect(calUid("run1", "host")).toBe("run1-host@basilbrass-headcount");
    expect(calUid("run1", 42)).toBe("run1-42@basilbrass-headcount");
  });
});

describe("reading the event time", () => {
  const ok = (r: ReturnType<typeof parseEventStart>) => {
    if (!r || "error" in r) throw new Error(`expected a time, got ${JSON.stringify(r)}`);
    return r.start.toISOString();
  };

  it("accepts the common ways people write it", () => {
    expect(ok(parseEventStart({ date: "2027-01-15", time: "19:30" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ date: "15/01/2027", time: "7:30 pm" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ date: "15 Jan 2027", time: "7.30pm" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ date: "Jan 15, 2027", time: "19:30 IST" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ start: "2027-01-15 19:30" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ start: "15 Jan 2027 7:30 pm" }))).toBe("2027-01-15T14:00:00.000Z");
    expect(ok(parseEventStart({ date: "2027-01-15T00:00:00.000Z", time: "1899-12-30T19:30:00.000Z" }))).toBe("2027-01-15T14:00:00.000Z"); // Excel cells
    expect(ok(parseEventStart({ start: "2027-01-15T19:30:00.000Z" }))).toBe("2027-01-15T14:00:00.000Z"); // Excel datetime cell
    expect(ok(parseEventStart({ date: "2027-01-15", time: "12:00 am" }))).toBe("2027-01-14T18:30:00.000Z");
  });

  it("returns nothing when no time was given, and a clear error for nonsense", () => {
    expect(parseEventStart({})).toBeNull();
    expect(parseEventStart({ date: "", time: "" })).toBeNull();
    expect(parseEventStart({ date: "2027-01-15" })).toMatchObject({ error: expect.stringMatching(/no start time/) });
    expect(parseEventStart({ time: "19:30" })).toMatchObject({ error: expect.stringMatching(/without an event_date/) });
    expect(parseEventStart({ date: "next friday", time: "19:30" })).toMatchObject({ error: expect.stringMatching(/could not be read/) });
    expect(parseEventStart({ date: "31/02/2027", time: "19:30" })).toMatchObject({ error: expect.stringMatching(/not a real date/) });
    expect(parseEventStart({ date: "2027-01-15", time: "25:00" })).toMatchObject({ error: expect.stringMatching(/could not be read/) });
    expect(parseEventStart({ date: "2027-01-15", time: "7" })).toMatchObject({ error: expect.stringMatching(/could not be read/) });
  });

  it("round-trips the board's datetime-local input as India time", () => {
    const d = fromLocalInput("2027-01-15T19:30")!;
    expect(d.toISOString()).toBe("2027-01-15T14:00:00.000Z");
    expect(toLocalInput(d)).toBe("2027-01-15T19:30");
    expect(fromLocalInput("garbage")).toBeNull();
  });
});

describe("calendar columns in the guest list", () => {
  it("leaves the official template exactly as before (no calendar, no new warnings)", async () => {
    const r = await parseRoster(await makeXlsx(), "t.xlsx");
    expect(r.ok).toBe(true);
    expect(r.event.eventStart).toBeUndefined();
    expect(r.warnings.join(" ")).not.toMatch(/calendar|event_date|event_time/i);
  });

  it("reads optional event_date, event_time, duration and venue columns", async () => {
    const r = await parseRoster(
      await makeXlsx({
        eventHeader: [...EH, "event_date", "event_time", "duration_minutes", "venue"],
        event: ["EV-01", "Dinner", 60, "host@example.com", 15, 45, "2027-01-15", "7:30 pm", 150, "JW Marriott, Pune"],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.event.eventStart?.toISOString()).toBe("2027-01-15T14:00:00.000Z");
    expect(r.event.eventDurationMinutes).toBe(150);
    expect(r.event.eventVenue).toBe("JW Marriott, Pune");
  });

  it("reads real Excel date and time cells", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Guests").addRows([["guest_id", "name", "email", "vip"], ["G001", "A", "a@example.com", "No"]]);
    const ws = wb.addWorksheet("Event");
    ws.addRow([...EH, "event_date", "event_time"]);
    // Excel stores wall-clock values; ExcelJS hands them back as UTC fields.
    ws.addRow(["EV-01", "Dinner", 60, "host@example.com", 15, 45, new Date(Date.UTC(2027, 0, 15)), new Date(Date.UTC(1899, 11, 30, 19, 30))]);
    const r = await parseRoster(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(r.ok).toBe(true);
    expect(r.event.eventStart?.toISOString()).toBe("2027-01-15T14:00:00.000Z");
  });

  it("never blocks an upload over the calendar fields: unreadable or past dates are warnings", async () => {
    const bad = await parseRoster(
      await makeXlsx({ eventHeader: [...EH, "event_date", "event_time"], event: ["EV-01", "Dinner", 60, "host@example.com", 15, 45, "someday", "19:30"] }),
    );
    expect(bad.ok).toBe(true);
    expect(bad.event.eventStart).toBeUndefined();
    expect(bad.warnings.join(" ")).toMatch(/could not be read.*Calendar invites are off/);

    const past = await parseRoster(
      await makeXlsx({ eventHeader: [...EH, "event_date", "event_time"], event: ["EV-01", "Dinner", 60, "host@example.com", 15, 45, "2020-01-15", "19:30"] }),
    );
    expect(past.ok).toBe(true);
    expect(past.event.eventStart).toBeUndefined();
    expect(past.warnings.join(" ")).toMatch(/in the past/);
  });
});

describe("calendar invites end to end", () => {
  const T0 = new Date("2026-12-01T10:00:00Z");
  const at = (min: number) => new Date(T0.getTime() + min * 60_000);
  let run: Run;
  const pk: Record<string, number> = {};
  const view = async () => (await getRunView(run.id))!;

  beforeAll(async () => {
    const roster = await parseRoster(
      await makeXlsx({
        guests: [
          ["G001", "Asha Rao", "asha@example.com", "No"],
          ["G002", "Bilal Khan", "bilal@example.com", "No"],
          ["G003", "Chetan Iyer", "chetan@example.com", "Yes"],
          ["G004", "Divya Menon", "divya@example.com", "No"],
        ],
        eventHeader: [...EH, "event_date", "event_time", "venue"],
        event: ["EV-CAL", "Calendar Dinner", 3, "host@example.com", 15, 45, "2027-01-15", "19:30", "JW Marriott, Pune"],
      }),
    );
    expect(roster.ok).toBe(true);
    run = (await startRun(roster, { fileName: "t.xlsx", ip: "test", now: T0 })).run;
    for (const g of (await view()).guests) pk[g.guestId] = g.id;
  });

  it("sends the host a calendar invite at upload, and tells guests when (without booking them yet)", async () => {
    const v = await view();
    const host = v.messages.filter((m) => m.toAddr === "host@example.com");
    expect(host.map((m) => m.subject)).toEqual([subjects.calendar("EV-CAL", "Calendar Dinner")]);
    expect(host[0].ics).toMatch(/METHOD:REQUEST/);
    expect(host[0].ics!.replace(/\r\n /g, "")).toContain("mailto:host@example.com");
    const invites = v.messages.filter((m) => m.kind === "invite");
    expect(invites).toHaveLength(4);
    for (const m of invites) {
      expect(m.ics).toBeNull(); // no seat yet, so nothing on their calendar
      expect(m.body).toContain("When: Friday, 15 Jan 2027");
      expect(m.body).toContain("Where: JW Marriott, Pune");
    }
  });

  it("books a calendar entry only for guests whose seat is confirmed at close", async () => {
    await handleReply({ runId: run.id, guestPk: pk.G001, text: "Yes, coming with my wife", source: "email", at: at(5) });
    await handleReply({ runId: run.id, guestPk: pk.G002, text: "Sorry, can't make it", source: "email", at: at(6) });
    await handleReply({ runId: run.id, guestPk: pk.G003, text: "Yes I'll be there", source: "email", at: at(7) });
    await handleReply({ runId: run.id, guestPk: pk.G004, text: "Yes, coming", source: "email", at: at(8) });
    expect((await tickRun(run.id, at(46))).status).toBe("closed");
    const v = await view();
    const byGuest = (id: string) => v.messages.filter((m) => m.direction === "out" && m.guestPk === pk[id]);
    const confirmed = (id: string) => byGuest(id).find((m) => m.kind === "confirmed");
    // Capacity 3: VIP G003 (1) + G001 party of 2 = 3, so G004 is waitlisted.
    expect(confirmed("G001")?.ics).toMatch(/PARTSTAT=ACCEPTED/);
    expect(confirmed("G001")!.ics!.replace(/\r\n /g, "")).toContain(`UID:${calUid(run.id, pk.G001)}`);
    expect(confirmed("G001")!.body).toContain("Add to Google Calendar: https://calendar.google.com/");
    expect(confirmed("G003")?.ics).toMatch(/SEQUENCE:0/);
    expect(byGuest("G004").find((m) => m.kind === "waitlisted")?.ics).toBeNull();
    expect(byGuest("G002").every((m) => !m.ics)).toBe(true);
    // The final report is untouched by the calendar feature.
    expect(v.run.finalReport).toContain("TOTAL HEADCOUNT | 3");
    expect(v.messages.filter((m) => m.subject === "[EV-CAL] Final headcount")).toHaveLength(1);
  });

  it("puts a promoted waitlist guest on the calendar too", async () => {
    await handleReply({ runId: run.id, guestPk: pk.G003, text: "Something came up, I can't come anymore", source: "email", at: at(60) });
    const v = await view();
    const promoted = v.messages.find((m) => m.guestPk === pk.G004 && m.kind === "promoted");
    expect(promoted?.ics).toMatch(/METHOD:REQUEST/);
  });

  it("moves everyone's entry when the host changes the time, and never emails a declined guest", async () => {
    const before = (await view()).messages.length;
    const res = await setEventTime(run.id, { start: ist("2027-01-16T20:00:00"), durationMinutes: 120, venue: "Conrad, Pune" }, at(70));
    expect(res).toMatchObject({ ok: true, changed: true, sequence: 1, guestsUpdated: 2 }); // G001 and G004
    const v = await view();
    const fresh = v.messages.slice(before);
    expect(fresh.map((m) => m.toAddr).sort()).toEqual(["asha@example.com", "divya@example.com", "host@example.com"]);
    for (const m of fresh) {
      expect(m.subject).toBe(subjects.timeChanged("EV-CAL", "Calendar Dinner"));
      const unfolded = m.ics!.replace(/\r\n /g, "");
      expect(unfolded).toContain("SEQUENCE:1");
      expect(unfolded).toContain("DTSTART:20270116T143000Z");
      expect(unfolded).toContain("LOCATION:Conrad\\, Pune");
    }
    expect(fresh.find((m) => m.toAddr === "asha@example.com")!.ics).toContain(`UID:${calUid(run.id, pk.G001)}`);
    expect(v.run.calendarSeq).toBe(1);
    expect(v.events.some((e) => e.type === "event_time_changed")).toBe(true);
  });

  it("does nothing when the same time is saved again", async () => {
    const before = (await view()).messages.length;
    const res = await setEventTime(run.id, { start: ist("2027-01-16T20:00:00"), durationMinutes: 120, venue: "Conrad, Pune" }, at(71));
    expect(res).toMatchObject({ ok: true, changed: false });
    expect((await view()).messages.length).toBe(before);
  });

  it("rejects bad input and stopped runs", async () => {
    expect(await setEventTime(run.id, { start: ist("2020-01-01T10:00:00"), durationMinutes: 60, venue: null })).toMatchObject({ ok: false, status: 400 });
    expect(await setEventTime(run.id, { start: ist("2027-01-16T20:00:00"), durationMinutes: 5, venue: null }, at(72))).toMatchObject({ ok: false, status: 400 });
    expect(await setEventTime("nope", { start: ist("2027-01-16T20:00:00"), durationMinutes: 60, venue: null }, at(72))).toMatchObject({ ok: false, status: 404 });

    const roster = await parseRoster(await makeXlsx({ event: ["EV-STOP", "Stopped", 10, "host@example.com", 15, 45] }));
    const stopped = (await startRun(roster, { fileName: "s.xlsx", ip: "test", now: T0 })).run;
    await stopRun(stopped.id);
    expect(await setEventTime(stopped.id, { start: ist("2027-01-16T20:00:00"), durationMinutes: 60, venue: null }, at(72))).toMatchObject({ ok: false, status: 409 });
  });

  it("can add the time after upload: host now, guests at close", async () => {
    const roster = await parseRoster(await makeXlsx({ guests: [["G001", "Asha", "asha2@example.com", "No"]], event: ["EV-LATE", "Late Set", 10, "host@example.com", 15, 45] }));
    const r = (await startRun(roster, { fileName: "l.xlsx", ip: "test", now: T0 })).run;
    let v = (await getRunView(r.id))!;
    expect(v.messages.some((m) => m.ics)).toBe(false); // no time, no calendar: behaviour as before
    const res = await setEventTime(r.id, { start: ist("2027-02-01T19:00:00"), durationMinutes: 180, venue: null }, at(10));
    expect(res).toMatchObject({ ok: true, changed: true, sequence: 0, guestsUpdated: 0 });
    v = (await getRunView(r.id))!;
    expect(v.messages.filter((m) => m.ics).map((m) => m.toAddr)).toEqual(["host@example.com"]);
    await handleReply({ runId: r.id, guestPk: v.guests[0].id, text: "yes coming", source: "email", at: at(11) });
    await tickRun(r.id, at(46));
    v = (await getRunView(r.id))!;
    expect(v.messages.find((m) => m.kind === "confirmed")?.ics).toMatch(/DTSTART:20270201T133000Z/);
  });
});
