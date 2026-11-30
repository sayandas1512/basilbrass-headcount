import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { parseRoster } from "@/lib/roster/parse";
import ExcelJS from "exceljs";
import { makeXlsx } from "./fixtures";

describe("roster validation", () => {
  it("accepts the official template example", async () => {
    const path = "tests/BasilBrass_Input_Template.xlsx";
    const buf = existsSync(path) ? readFileSync(path) : await makeXlsx();
    const r = await parseRoster(buf, "template.xlsx");
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.guests).toEqual([{ guestId: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true, row: 2 }]);
    expect(r.event).toMatchObject({ eventId: "EV-01", venueCapacity: 60, hostEmail: "host@example.com", reminderGapMinutes: 15, rsvpWindowMinutes: 45 });
  });

  it("rejects an empty file", async () => {
    const r = await parseRoster(new Uint8Array(), "x.xlsx");
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/empty/);
  });

  it("rejects CSV and non-excel files", async () => {
    const r = await parseRoster(Buffer.from("guest_id,name\nG001,A"), "list.csv");
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/CSV/);
  });

  it("rejects a corrupted zip", async () => {
    const r = await parseRoster(Buffer.from("PK\u0003\u0004garbage"), "x.xlsx");
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/could not be opened/);
  });

  it("reports a missing Guests sheet", async () => {
    const r = await parseRoster(await makeXlsx({ guests: null }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/Missing sheet "Guests"/);
  });

  it("reports a missing Event sheet", async () => {
    const r = await parseRoster(await makeXlsx({ event: null }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/Missing sheet "Event"/);
  });

  it("matches sheet names case-insensitively", async () => {
    const r = await parseRoster(await makeXlsx({ sheetNames: { guests: "guests", event: "EVENT " } }));
    expect(r.ok).toBe(true);
  });

  it("rejects an empty guest list", async () => {
    const r = await parseRoster(await makeXlsx({ guests: [] }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/guest list is empty/);
  });

  it("rejects a guest with no email and names the row", async () => {
    const r = await parseRoster(await makeXlsx({ guests: [["G001", "A", "a@x.com", "No"], ["G002", "Ravi", "", "No"]] }));
    expect(r.ok).toBe(false);
    expect(r.errors).toContain("Guests row 3: G002 (Ravi) has no email address.");
  });

  it("rejects invalid emails and duplicate IDs", async () => {
    const r = await parseRoster(await makeXlsx({ guests: [["G001", "A", "not-an-email", "No"], ["G002", "B", "b@x.com", "No"], ["G002", "C", "c@x.com", "No"]] }));
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/invalid email/);
    expect(r.errors.join("\n")).toMatch(/duplicate/);
  });

  it("rejects an event with no host email", async () => {
    const r = await parseRoster(await makeXlsx({ event: ["EV-01", "Dinner", 60, "", 15, 45] }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/no host_email/);
    expect(r.hostEmailValid).toBe(false);
  });

  it("rejects bad numbers", async () => {
    const r = await parseRoster(await makeXlsx({ event: ["EV-01", "Dinner", "sixty", "h@x.com", 0, -5] }));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBe(3);
  });

  it("rejects a missing event id but still knows the host for the rejection email", async () => {
    const r = await parseRoster(await makeXlsx({ event: ["", "Dinner", 60, "h@x.com", 15, 45] }));
    expect(r.ok).toBe(false);
    expect(r.hostEmailValid).toBe(true);
  });

  it("handles hyperlinked email cells and odd VIP values with warnings", async () => {
    const r = await parseRoster(
      await makeXlsx({
        guests: [
          ["G001", "A", { text: "A@X.com", hyperlink: "mailto:a@x.com" }, "y"],
          ["G002", "B", "b@x.com", "maybe"],
          ["G003", "C", " c@x.com ", ""],
        ],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.guests.map((g) => [g.email, g.vip])).toEqual([["a@x.com", true], ["b@x.com", false], ["c@x.com", false]]);
    expect(r.warnings.join(" ")).toMatch(/not recognised/);
  });

  it("warns when reminders can't fit and when the window exceeds two hours", async () => {
    const r = await parseRoster(await makeXlsx({ event: ["EV-01", "Dinner", 60, "h@x.com", 200, 180] }));
    expect(r.ok).toBe(true);
    expect(r.warnings.join(" ")).toMatch(/no reminders/);
    expect(r.warnings.join(" ")).toMatch(/120 minutes/);
  });

  it("skips blank rows", async () => {
    const r = await parseRoster(await makeXlsx({ guests: [["G001", "A", "a@x.com", "No"], [null, null, null, null], ["G002", "B", "b@x.com", "No"]] }));
    expect(r.ok).toBe(true);
    expect(r.guests.length).toBe(2);
  });
});

describe("roster layouts people actually send", () => {
  const book = async (sheets: { name: string; rows: unknown[][] }[]) => {
    const wb = new ExcelJS.Workbook();
    for (const sh of sheets) {
      const ws = wb.addWorksheet(sh.name);
      sh.rows.forEach((r) => ws.addRow(r));
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  };
  const GH = ["guest_id", "name", "email", "vip"];
  const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
  const EV = ["EV-09", "Dinner", 20, "host@example.com", 15, 45];

  it("skips a title row above the headers", async () => {
    const r = await parseRoster(
      await book([
        { name: "Guests", rows: [["Diwali dinner - guest list"], GH, ["G001", "Asha", "asha@example.com", "No"]] },
        { name: "Event", rows: [["Event details"], EH, EV] },
      ]),
    );
    expect(r.errors).toEqual([]);
    expect(r.guests).toHaveLength(1);
    expect(r.event).toMatchObject({ eventId: "EV-09", venueCapacity: 20 });
  });

  it("reads an Event sheet laid out vertically (field | value)", async () => {
    const r = await parseRoster(
      await book([
        { name: "Guests", rows: [GH, ["G001", "Asha", "asha@example.com", "Yes"]] },
        { name: "Event", rows: EH.map((h, i) => [h, EV[i]]) },
      ]),
    );
    expect(r.errors).toEqual([]);
    expect(r.event).toMatchObject({ eventId: "EV-09", eventName: "Dinner", venueCapacity: 20, hostEmail: "host@example.com", reminderGapMinutes: 15, rsvpWindowMinutes: 45 });
  });

  it("accepts 'Guest List' and 'Event Details' sheet names", async () => {
    const r = await parseRoster(await book([{ name: "Guest List", rows: [GH, ["G001", "Asha", "asha@example.com", "No"]] }, { name: "Event Details", rows: [EH, EV] }]));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("still names the missing columns when no header is recognisable", async () => {
    const r = await parseRoster(await book([{ name: "Guests", rows: [["Person", "Phone"], ["A", "1"]] }, { name: "Event", rows: [EH, EV] }]));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/guest_id/);
  });
});
