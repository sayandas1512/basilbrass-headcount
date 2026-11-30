// Builds the one-click sample files served from /samples/ on the upload page.
// Every address is on example.com (reserved), so the app logs those emails as "simulated" and nothing is sent.
// Usage: npx tsx scripts/make-samples.ts
import ExcelJS from "exceljs";
import { mkdirSync } from "node:fs";

const OUT = "public/samples";
mkdirSync(OUT, { recursive: true });

const GUEST_HEAD = ["guest_id", "name", "email", "vip"];
const EVENT_HEAD = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];

async function write(file: string, guests: unknown[][], event: unknown[] | null) {
  const wb = new ExcelJS.Workbook();
  const g = wb.addWorksheet("Guests");
  g.addRow(GUEST_HEAD);
  guests.forEach((r) => g.addRow(r));
  g.getRow(1).font = { bold: true };
  g.columns.forEach((c) => (c.width = 26));
  if (event) {
    const e = wb.addWorksheet("Event");
    e.addRow(EVENT_HEAD);
    e.addRow(event);
    e.getRow(1).font = { bold: true };
    e.columns.forEach((c) => (c.width = 22));
  }
  await wb.xlsx.writeFile(`${OUT}/${file}`);
  console.log("wrote", `${OUT}/${file}`);
}

async function main() {
// A realistic event: 8 guests, 2 VIPs, 8 seats. Closes in 90 minutes, or press "Close RSVPs now".
await write(
  "Sample_Diwali_Client_Dinner.xlsx",
  [
    ["G001", "Ananya Kulkarni", "ananya@example.com", "Yes"],
    ["G002", "Rohan Mehta", "rohan@example.com", "No"],
    ["G003", "Meera Joshi", "meera@example.com", "No"],
    ["G004", "Kabir Shah", "kabir@example.com", "No"],
    ["G005", "Sara D'Souza", "sara@example.com", "No"],
    ["G006", "Dev Patil", "dev@example.com", "No"],
    ["G007", "Ira Nair", "ira@example.com", "No"],
    ["G008", "Vikram Rao", "vikram@example.com", "Yes"],
  ],
  ["EV-SAMPLE", "Diwali Client Dinner (sample)", 8, "host@example.com", 30, 90],
);

// Deliberately broken: no Event sheet, one guest without an email, one with an invalid email.
await write(
  "Sample_Broken_Guest_List.xlsx",
  [
    ["G001", "Ananya Kulkarni", "ananya@example.com", "Yes"],
    ["G002", "Rohan Mehta", "", "No"],
    ["G003", "Meera Joshi", "meera-at-example", "No"],
  ],
  null,
);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
