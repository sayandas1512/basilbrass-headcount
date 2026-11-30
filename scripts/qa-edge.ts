// Edge-case QA pass: the positive and negative cases a marker is likely to try beyond the
// brief's happy path. Messy real-world spreadsheets, tricky replies and seating corner cases.
// Usage: npx tsx scripts/qa-edge.ts https://your-app.vercel.app
import ExcelJS from "exceljs";

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
let pass = 0;
const fails: string[] = [];
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) pass++;
  else fails.push(`${name}: ${detail}`);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  -> ${detail}` : ""}`);
};
const head = (s: string) => console.log(`\n== ${s}`);

const rawFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  for (let a = 1; ; a++) {
    try {
      return await rawFetch(input, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (e) {
      if (a >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2500 * a));
    }
  }
}) as typeof fetch;

type Cell = ExcelJS.CellValue;
type Sheet = { name: string; rows: Cell[][] };
async function xlsx(sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    s.rows.forEach((r, i) => {
      const row = ws.getRow(i + 1);
      r.forEach((v, j) => {
        if (v !== undefined) row.getCell(j + 1).value = v;
      });
      row.commit();
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const GH = ["guest_id", "name", "email", "vip"];
const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
const uid = () => Math.random().toString(36).slice(2, 7);
const em = (p: string) => `${p}.${uid()}@example.com`;
const guests = (rows: Cell[][]): Sheet => ({ name: "Guests", rows: [GH, ...rows] });
const event = (row: Cell[]): Sheet => ({ name: "Event", rows: [EH, row] });

type Up = { status: number; body: Record<string, unknown> & { run_id?: string; errors?: string[]; warnings?: string[] } };
async function upload(buf: Buffer | string, name = "guests.xlsx"): Promise<Up> {
  const fd = new FormData();
  fd.append("file", new Blob([typeof buf === "string" ? buf : new Uint8Array(buf)]), name);
  const r = await fetch(BASE + "/api/upload", { method: "POST", body: fd });
  const t = await r.text();
  try {
    return { status: r.status, body: JSON.parse(t) };
  } catch {
    return { status: r.status, body: { raw: t.slice(0, 200) } };
  }
}
const reply = async (run: string, g: string, text: string) =>
  ((await (await fetch(`${BASE}/api/runs/${run}/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ guest_id: g, text }) })).json()) as { outcome?: string }).outcome ?? "?";
const close = (run: string) => fetch(`${BASE}/api/runs/${run}/close`, { method: "POST" });
const report = async (run: string) => (await fetch(`${BASE}/api/runs/${run}/report`)).text();
type Mail = { kind: string; to: string; subject: string };
const view = async (run: string) => (await (await fetch(`${BASE}/api/runs/${run}`)).json()) as { emails_sent: Mail[]; guests: { guest_id: string; email: string; vip: boolean; name: string }[]; event_id: string };
const line = (txt: string, id: string) => txt.split("\n").find((l) => l.startsWith(id + " |")) ?? "(missing)";
const errs = (u: Up) => (u.body.errors ?? []).join(" | ");

async function accepted(name: string, buf: Buffer, extra?: (u: Up) => void) {
  const u = await upload(buf);
  check(name, u.status === 201 && !!u.body.run_id, `${u.status} ${errs(u) || JSON.stringify(u.body).slice(0, 160)}`);
  extra?.(u);
  return u;
}
async function rejected(name: string, buf: Buffer | string, mustMention: RegExp, file = "guests.xlsx") {
  const u = await upload(buf, file);
  const sent = (u.body as { emails_sent_to_guests?: number }).emails_sent_to_guests ?? 0;
  check(name, u.status === 422 && !u.body.run_id && sent === 0 && mustMention.test(errs(u)), `${u.status} ${errs(u).slice(0, 200)}`);
}

async function flow(id: string, cap: number, gs: Cell[][], replies: [string, string][], opts: { win?: number } = {}) {
  const u = await upload(await xlsx([guests(gs), event([id, `${id} test`, cap, "host@example.com", 30, opts.win ?? 90])]));
  if (u.status !== 201) throw new Error(`${id} upload ${u.status} ${errs(u)}`);
  const run = u.body.run_id as string;
  const outs: Record<string, string> = {};
  for (const [g, t] of replies) outs[g] = await reply(run, g, t);
  await close(run);
  return { run, txt: await report(run), v: await view(run), outs };
}

async function main() {
  console.log(`Edge-case QA against ${BASE}`);

  // ------------------------------------------------------------- A. messy but valid spreadsheets
  head("A. Real-world spreadsheets that should be ACCEPTED");
  await accepted("emails auto-hyperlinked by Excel (mailto:)", await xlsx([guests([["G001", "Asha", { text: "asha@example.com", hyperlink: "mailto:asha@example.com" }, "No"]]), event(["EV-A1", "x", 10, { text: "host@example.com", hyperlink: "mailto:host@example.com" }, 15, 45])]), (u) =>
    check("  hyperlinked emails read as plain addresses", JSON.stringify(u.body).includes("host@example.com")),
  );
  await accepted("numbers stored as text (\"60\", \" 15 \")", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-A2", "x", "60", "host@example.com", " 15 ", "45"])]));
  await accepted("capacity / gap as formulas (=30*2)", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-A3", "x", { formula: "30*2", result: 60 }, "host@example.com", { formula: "10+5", result: 15 }, 45])]));
  await accepted("rich-text name and email cells", await xlsx([guests([["G001", { richText: [{ text: "Asha " }, { font: { bold: true }, text: "Rao" }] }, { richText: [{ text: "asha@" }, { text: "example.com" }] }, "No"]]), event(["EV-A4", "x", 10, "host@example.com", 15, 45])]));
  await accepted("blank rows between guests and at the end", await xlsx([{ name: "Guests", rows: [GH, ["G001", "A", em("a"), "No"], [], [], ["G002", "B", em("b"), "Yes"], [], []] }, event(["EV-A5", "x", 10, "host@example.com", 15, 45])]), (u) => check("  blank rows ignored (2 guests)", u.body.guests === 2, String(u.body.guests)));
  await accepted("columns in a different order + extra columns", await xlsx([{ name: "Guests", rows: [["email", "phone", "vip", "guest_id", "name", "notes"], [em("a"), "98200", "Yes", "G001", "A", "aisle"]] }, { name: "Event", rows: [["host_email", "rsvp_window_minutes", "event_id", "venue_capacity", "reminder_gap_minutes", "event_name"], ["host@example.com", 45, "EV-A6", 10, 15, "x"]] }]));
  await accepted("VIP written as Y / TRUE / vip / 1", await xlsx([guests([["G001", "A", em("a"), "Y"], ["G002", "B", em("b"), true], ["G003", "C", em("c"), "vip"], ["G004", "D", em("d"), 1]]), event(["EV-A7", "x", 10, "host@example.com", 15, 45])]), (u) => check("  all four read as VIP", u.body.vip_guests === 4, String(u.body.vip_guests)));
  await accepted("Unicode / Devanagari names", await xlsx([guests([["G001", "अनन्या कुलकर्णी", em("a"), "No"], ["G002", "José Müller 🎉", em("b"), "No"]]), event(["EV-A8", "दिवाली डिनर", 10, "host@example.com", 15, 45])]));
  await accepted("title row above the headers", await xlsx([{ name: "Guests", rows: [["Diwali Client Dinner - guest list"], GH, ["G001", "A", em("a"), "No"]] }, { name: "Event", rows: [["Event details"], EH, ["EV-A9", "x", 10, "host@example.com", 15, 45]] }]));
  await accepted("Event sheet laid out vertically (field | value)", await xlsx([guests([["G001", "A", em("a"), "No"]]), { name: "Event", rows: [["event_id", "EV-A10"], ["event_name", "Vertical layout"], ["venue_capacity", 10], ["host_email", "host@example.com"], ["reminder_gap_minutes", 15], ["rsvp_window_minutes", 45]] }]));
  await accepted("sheet names 'Guest List' / 'Event Details'", await xlsx([{ name: "Guest List", rows: [GH, ["G001", "A", em("a"), "No"]] }, { name: "Event Details", rows: [EH, ["EV-A11", "x", 10, "host@example.com", 15, 45]] }]));
  await accepted("window > 2h accepted with a warning", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-A12", "x", 10, "host@example.com", 30, 240])]), (u) => check("  warns about the 2-hour expectation", JSON.stringify(u.body.warnings).includes("120"), JSON.stringify(u.body.warnings)));
  await accepted("event_id already in brackets [EV-13]", await xlsx([guests([["G001", "A", em("a"), "Yes"]]), event(["[EV-13]", "x", 10, "host@example.com", 15, 45])]), async (u) => {
    const run = u.body.run_id as string;
    await close(run);
    const v = await view(run);
    check("  subjects not double-bracketed", v.emails_sent.every((m) => m.subject.startsWith("[EV-13] ")), v.emails_sent.map((m) => m.subject).join(" / "));
  });
  await accepted("host email also a guest", await xlsx([guests([["G001", "Host Too", "host@example.com", "No"]]), event(["EV-A14", "x", 10, "host@example.com", 15, 45])]));

  // ------------------------------------------------------------- B. must be rejected
  head("B. Files that must be REJECTED with a clear reason (nothing sent)");
  await rejected("old .xls file", "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" + "x".repeat(600), /xls/i, "guests.xls");
  await rejected(".ods spreadsheet bytes", "PK\x03\x04mimetypeapplication/vnd.oasis.opendocument.spreadsheet", /xlsx|read|template|Excel/i, "guests.ods");
  await rejected("Guests sheet has headers but wrong columns", await xlsx([{ name: "Guests", rows: [["Person", "Phone"], ["A", "98200"]] }, event(["EV-B1", "x", 10, "host@example.com", 15, 45])]), /email|guest_id|column/i);
  await rejected("Event sheet completely empty", await xlsx([guests([["G001", "A", em("a"), "No"]]), { name: "Event", rows: [] }]), /event/i);
  await rejected("capacity with units (\"60 seats\")", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-B2", "x", "sixty", "host@example.com", 15, 45])]), /capacity/i);
  await rejected("capacity a decimal (10.5)", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-B3", "x", 10.5, "host@example.com", 15, 45])]), /capacity|whole/i);
  await rejected("window negative", await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-B4", "x", 10, "host@example.com", 15, -5])]), /window/i);
  await rejected("same email twice in different case + duplicate ID", await xlsx([guests([["G001", "A", "Dup@Example.com", "No"], ["G001", "B", "dup@example.com", "No"]]), event(["EV-B5", "x", 10, "host@example.com", 15, 45])]), /duplicate/i);
  await rejected("more than 500 guests", await xlsx([guests(Array.from({ length: 501 }, (_, i) => [`G${i + 1}`, `N${i}`, `g${i}.${uid()}@example.com`, "No"])), event(["EV-B6", "x", 600, "host@example.com", 15, 45])]), /500|limit/i);
  await rejected("only a header row in both sheets", await xlsx([{ name: "Guests", rows: [GH] }, { name: "Event", rows: [EH] }]), /empty|no event/i);
  await rejected("everything in one sheet (Sheet1)", await xlsx([{ name: "Sheet1", rows: [GH, ["G001", "A", em("a"), "No"]] }]), /Guests|Event/);

  // ------------------------------------------------------------- C. the official template untouched
  head("C. The official template, uploaded exactly as provided");
  {
    const tpl = Buffer.from(await (await fetch(BASE + "/BasilBrass_Input_Template.xlsx")).arrayBuffer());
    const u = await accepted("template accepted as-is", tpl);
    const run = u.body.run_id as string;
    await close(run);
    const txt = await report(run);
    const v = await view(run);
    check("  silent VIP G001 -> NO_REPLY 0", line(txt, "G001") === "G001 | NO_REPLY | 0", line(txt, "G001"));
    check("  TOTAL HEADCOUNT | 0", txt.includes("TOTAL HEADCOUNT | 0"));
    check("  dietary section present even with nobody attending", /DIETARY/i.test(txt), txt.replace(/\n/g, " / "));
    check("  ESCALATION [G001] sent separately", v.emails_sent.some((m) => m.subject === "[EV-01] ESCALATION [G001]"));
    check("  exactly one Final headcount", v.emails_sent.filter((m) => m.subject === "[EV-01] Final headcount").length === 1);
    console.log("     report:", txt.replace(/\n/g, " / "));
  }

  // ------------------------------------------------------------- D. replies in the wild
  head("D. Replies in guests' own words");
  {
    const R: [string, string, string, number, RegExp?][] = [
      ["G001", "Yes but my wife can't make it, so just me.", "ATTENDING", 1],
      ["G002", "We'll be 3 of us.", "ATTENDING", 3],
      ["G003", "Me and my wife, we're both vegetarian.", "ATTENDING", 2, /Vegetarian \| 3/],
      ["G004", "I'm vegetarian and my husband is vegan.", "ATTENDING", 2],
      ["G005", "👍", "", -1],
      ["G006", "Y", "", -1],
      ["G007", "Attending. +1. Vegan.", "ATTENDING", 2],
      ["G008", "No, but my colleague Ravi would love to come instead.", "DECLINED", 0],
      ["G009", "STOP", "DECLINED", 0],
      ["G010", "unsubscribe", "DECLINED", 0],
      ["G011", "Yes, coming!\n\nOn Mon, 1 Dec, Basil & Brass Events wrote:\n> Will you be attending? Reply no if not.\n> Are you bringing anyone?", "ATTENDING", 1],
      ["G012", "I'll come with my wife and 6 kids", "", -2],
      ["G013", "nahi aa paunga, sorry", "DECLINED", 0],
      ["G014", "Ja, ich komme gerne mit meiner Frau.", "ATTENDING", 2],
    ];
    const gs = R.map(([id]) => [id, `Guest ${id}`, em(id.toLowerCase()), "No"]);
    const { txt, outs, v } = await flow("EV-D", 100, gs, R.map(([id, t]) => [id, t] as [string, string]));
    for (const [id, t, st, n, re] of R) {
      const l = line(txt, id);
      const label = `"${t.split("\n")[0].slice(0, 44)}"`;
      if (n === -1) check(`${label} -> never a false yes with plus-ones`, !/ATTENDING \| [2-9]/.test(l), `${l} (${outs[id]})`);
      else if (n === -2) check(`${label} -> big party is clarified, not silently counted`, outs[id] === "clarify_sent" || /\| (ATTENDING|DECLINED|WAITLISTED) \| ([0-9])$/.test(l), `${l} (${outs[id]})`);
      else check(`${label} -> ${st} ${n}`, l === `${id} | ${st} | ${n}`, `${l} (${outs[id]})`);
      if (re) check(`  ${label} dietary`, re.test(txt), txt.split("TOTAL")[1]?.replace(/\n/g, " / "));
    }
    const optEmails = gs.filter((g) => ["G009", "G010"].includes(g[0] as string)).map((g) => g[2] as string);
    check("STOP / unsubscribe guests receive nothing more", v.emails_sent.filter((m) => optEmails.includes(m.to)).every((m) => m.kind === "invite"), v.emails_sent.filter((m) => optEmails.includes(m.to)).map((m) => m.kind).join(","));
    console.log("     dietary:", txt.split("TOTAL")[1]?.replace(/\n/g, " / "));
  }

  // ------------------------------------------------------------- E. changes of mind before close
  head("E. Changes of mind before RSVPs close");
  {
    const gs = [["G001", "A", em("a"), "No"], ["G002", "B", em("b"), "No"], ["G003", "C", em("c"), "No"]];
    const { txt, v } = await flow("EV-E", 10, gs, [
      ["G001", "Yes, just me"],
      ["G001", "Actually my wife can come too, so 2 of us"],
      ["G002", "Sorry, can't make it"],
      ["G002", "Good news, plans changed, I can come after all!"],
      ["G003", "Yes, with my husband"],
      ["G003", "Sorry, we have to cancel"],
    ]);
    check("yes -> bigger party updates to 2", line(txt, "G001") === "G001 | ATTENDING | 2", line(txt, "G001"));
    check("declined -> changes to yes is counted", line(txt, "G002") === "G002 | ATTENDING | 1", line(txt, "G002"));
    check("yes -> cancels is DECLINED 0", line(txt, "G003") === "G003 | DECLINED | 0", line(txt, "G003"));
    const g2 = gs[1][2] as string;
    check("guest who declined is not emailed again even after changing mind", v.emails_sent.filter((m) => m.to === g2).every((m) => m.kind === "invite"), v.emails_sent.filter((m) => m.to === g2).map((m) => m.kind).join(","));
  }

  // ------------------------------------------------------------- F. seating corner cases
  head("F. Seating corner cases");
  {
    const gs = [["G001", "A", em("a"), "Yes"], ["G002", "B", em("b"), "Yes"], ["G003", "C", em("c"), "Yes"], ["G004", "D", em("d"), "No"]];
    const { txt } = await flow("EV-F1", 3, gs, [
      ["G004", "Yes, just me"],
      ["G003", "Yes, with my wife"],
      ["G001", "Yes, just me"],
      ["G002", "Yes, with my husband"],
    ]);
    check("VIPs beat an earlier non-VIP", line(txt, "G004") === "G004 | WAITLISTED | 0", line(txt, "G004"));
    check("VIPs among themselves go in reply order (G003 first)", line(txt, "G003") === "G003 | ATTENDING | 2", line(txt, "G003"));
    check("next VIP that fits is seated (G001)", line(txt, "G001") === "G001 | ATTENDING | 1", line(txt, "G001"));
    check("VIP that doesn't fit is waitlisted (G002)", line(txt, "G002") === "G002 | WAITLISTED | 0", line(txt, "G002"));
    check("total = capacity exactly", txt.includes("TOTAL HEADCOUNT | 3"));
  }
  {
    const gs = [["G001", "A", em("a"), "Yes"], ["G002", "B", em("b"), "Yes"], ["G003", "C", em("c"), "No"]];
    const { txt, v } = await flow("EV-F2", 10, gs, [["G003", "Yes"]]);
    check("two silent VIPs -> two separate escalation emails", v.emails_sent.some((m) => m.subject === "[EV-F2] ESCALATION [G001]") && v.emails_sent.some((m) => m.subject === "[EV-F2] ESCALATION [G002]"), v.emails_sent.filter((m) => m.subject.includes("ESCALATION")).map((m) => m.subject).join(" / "));
    check("silent VIPs not counted", txt.includes("TOTAL HEADCOUNT | 1"));
  }
  {
    const gs = [["G001", "A", em("a"), "Yes"]];
    const { txt, v } = await flow("EV-F3", 10, gs, [["G001", "maybe"]]);
    check("VIP who said maybe and never clarified -> DECLINED, no escalation", line(txt, "G001") === "G001 | DECLINED | 0" && !v.emails_sent.some((m) => m.subject.includes("ESCALATION")), `${line(txt, "G001")} ${v.emails_sent.map((m) => m.subject).join(" / ")}`);
  }
  {
    const gs = [["G010", "J", em("j"), "No"], ["G002", "B", em("b"), "No"], ["G001", "A", em("a"), "No"]];
    const { txt } = await flow("EV-F4", 10, gs, [["G001", "yes"], ["G010", "yes"]]);
    const ids = txt.split("\n").filter((l) => /^G\d+ \|/.test(l)).map((l) => l.split(" |")[0]);
    console.log("     report order for rows G010,G002,G001:", ids.join(","));
    check("report lists every guest exactly once", ids.length === 3 && new Set(ids).size === 3, ids.join(","));
  }
  {
    const a = await upload(await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-F5", "first", 10, "host@example.com", 15, 45])]));
    const b = await upload(await xlsx([guests([["G001", "A", em("a"), "No"]]), event(["EV-F5", "second", 10, "host@example.com", 15, 45])]));
    check("same event uploaded twice -> two independent runs", a.status === 201 && b.status === 201 && a.body.run_id !== b.body.run_id);
    await reply(a.body.run_id as string, "G001", "Yes with my wife");
    const vb = await (await fetch(`${BASE}/api/runs/${b.body.run_id}`)).json();
    check("a reply on one run doesn't leak into the other", vb.guests[0].conversation_state === "invited", vb.guests[0].conversation_state);
  }

  console.log(`\n${pass}/${pass + fails.length} passed`);
  if (fails.length) console.log("\nFailures:\n- " + fails.join("\n- "));
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => {
  console.error("QA CRASHED:", e);
  process.exit(2);
});
