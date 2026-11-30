// End-to-end smoke test against any deployment, the way an automated grader would call it.
// Usage: npx tsx scripts/smoke.ts https://your-app.vercel.app
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

async function xlsx(guests: unknown[][] | null, event: unknown[] | null, names = { g: "Guests", e: "Event" }) {
  const wb = new ExcelJS.Workbook();
  if (guests) {
    const ws = wb.addWorksheet(names.g);
    ws.addRow(["guest_id", "name", "email", "vip"]);
    guests.forEach((r) => ws.addRow(r));
  }
  if (event) {
    const ws = wb.addWorksheet(names.e);
    ws.addRow(["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"]);
    ws.addRow(event);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function upload(buf: Buffer, name = "test.xlsx", path = "/api/upload") {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)]), name);
  const res = await fetch(BASE + path, { method: "POST", body: fd });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function main() {
  console.log(`Smoke testing ${BASE}\n`);
  const home = await fetch(BASE + "/");
  check("home page loads without login", home.status === 200);

  // Valid: the official template
  const tpl = readFileSync("tests/BasilBrass_Input_Template.xlsx");
  const ok = await upload(tpl, "BasilBrass_Input_Template.xlsx");
  check("template accepted (201)", ok.status === 201, String(ok.status));

  // Invalid cases: each must be 422 with an explanation and zero guest emails
  const bad: [string, Buffer, string?][] = [
    ["missing Event sheet", await xlsx([["G001", "A", "a@example.com", "No"]], null)],
    ["missing Guests sheet", await xlsx(null, ["EV-02", "X", 10, "h@example.com", 5, 15])],
    ["empty guest list", await xlsx([], ["EV-02", "X", 10, "h@example.com", 5, 15])],
    ["guest with no email", await xlsx([["G001", "A", "", "No"]], ["EV-02", "X", 10, "h@example.com", 5, 15])],
    ["no host email", await xlsx([["G001", "A", "a@example.com", "No"]], ["EV-02", "X", 10, "", 5, 15])],
    ["capacity not a number", await xlsx([["G001", "A", "a@example.com", "No"]], ["EV-02", "X", "lots", "h@example.com", 5, 15])],
    ["csv instead of xlsx", Buffer.from("guest_id,name\nG001,A\n"), "list.csv"],
    ["empty file", Buffer.alloc(0)],
  ];
  for (const [name, buf, fname] of bad) {
    const r = await upload(buf, fname);
    const errs = r.body.errors as string[] | undefined;
    check(`rejects ${name} (422, explained, nothing sent)`, r.status === 422 && !!errs?.length && r.body.emails_sent_to_guests === 0, `${r.status} ${errs?.[0] ?? ""}`);
  }
  const nofile = await fetch(BASE + "/api/upload", { method: "POST", body: new FormData() });
  check("no file -> 400, no crash", nofile.status === 400 || nofile.status === 422, String(nofile.status));

  // Full flow: capacity 3, VIP silent, replies, close, report
  const flow = await upload(
    await xlsx(
      [
        ["G001", "Asha", "asha@example.com", "No"],
        ["G002", "Bilal", "bilal@example.com", "No"],
        ["G003", "Chetan", "chetan@example.com", "No"],
        ["G004", "Divya", "divya@example.com", "Yes"],
      ],
      ["EV-SMOKE", "Smoke Dinner", 3, "host@example.com", 2, 6],
    ),
  );
  check("flow upload accepted", flow.status === 201);
  const run = flow.body.run_id as string;
  const reply = async (guest_id: string, text: string) =>
    (await (await fetch(`${BASE}/api/runs/${run}/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ guest_id, text }) })).json()) as { outcome: string };
  check("yes with wife", (await reply("G001", "Yes! Will bring my wife, she is vegetarian")).outcome === "attending_request");
  check("decline", (await reply("G002", "Sorry, can't make it")).outcome === "declined");
  check("yes + 1 (will not fit)", (await reply("G003", "Coming, me + 1")).outcome === "attending_request");
  await fetch(`${BASE}/api/runs/${run}/close`, { method: "POST" });
  const rep = await fetch(`${BASE}/api/runs/${run}/report`);
  const text = await rep.text();
  check("report lines", text.startsWith("G001 | ATTENDING | 2\nG002 | DECLINED | 0\nG003 | WAITLISTED | 0\nG004 | NO_REPLY | 0"), text.split("\n")[0]);
  check("total headcount", text.includes("TOTAL HEADCOUNT | 2"));
  check("dietary count", text.includes("Vegetarian | "));
  const status = (await (await fetch(`${BASE}/api/runs/${run}`)).json()) as { emails_sent: { subject: string }[] };
  const subjects = status.emails_sent.map((e) => e.subject);
  check("escalation for silent VIP", subjects.includes("[EV-SMOKE] ESCALATION [G004]"));
  check("final headcount email", subjects.filter((s) => s === "[EV-SMOKE] Final headcount").length === 1);
  check("every subject tagged", subjects.every((s) => s.startsWith("[EV-SMOKE]")));
  const board = await fetch(`${BASE}/runs/${run}`);
  check("board page renders", board.status === 200);
  const pdf = await fetch(`${BASE}/api/runs/${run}/caterer?format=pdf`);
  check("caterer PDF", pdf.status === 200 && (pdf.headers.get("content-type") || "").includes("pdf"));
  const missing = await fetch(`${BASE}/api/runs/doesnotexist`);
  check("unknown run -> 404 JSON", missing.status === 404);

  console.log(`\n${failures === 0 ? "ALL PASSED" : `${failures} FAILED`}`);
  process.exit(failures ? 1 : 0);
}
main();
