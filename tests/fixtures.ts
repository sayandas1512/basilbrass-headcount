import ExcelJS from "exceljs";

export type GuestRow = (string | number | null | undefined | Record<string, unknown>)[];

export async function makeXlsx(opts: {
  guests?: GuestRow[] | null;
  guestHeader?: string[];
  event?: (string | number | null)[] | null;
  eventHeader?: string[];
  sheetNames?: { guests?: string; event?: string };
} = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  if (opts.guests !== null) {
    const ws = wb.addWorksheet(opts.sheetNames?.guests ?? "Guests");
    ws.addRow(opts.guestHeader ?? ["guest_id", "name", "email", "vip"]);
    for (const r of opts.guests ?? [["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"]]) ws.addRow(r as never);
  }
  if (opts.event !== null) {
    const ws = wb.addWorksheet(opts.sheetNames?.event ?? "Event");
    ws.addRow(opts.eventHeader ?? ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"]);
    ws.addRow(opts.event ?? ["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
