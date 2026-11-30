import type { Guest, Run } from "./db/schema";
import { provisional } from "./engine/run";
import { dietarySummary, totalHeadcount, type AllocResult } from "./engine/allocate";
import { ALLERGY_KEYS, dietaryLabel } from "./rsvp/dietary";

export function currentAllocation(run: Run, gs: Guest[]): AllocResult[] {
  if (run.status === "closed") {
    return gs.map((g) => ({ guestId: g.guestId, status: (g.finalStatus ?? "NO_REPLY") as AllocResult["status"], count: g.finalCount ?? 0 }));
  }
  return provisional(gs, run.venueCapacity);
}

/**
 * How much over-ordering the verified count avoids, compared with the manual way:
 * a spreadsheet that counts every guest who hasn't explicitly declined (no replies and
 * "maybe"s included, to be safe) plus every companion mentioned, with no capacity cut.
 */
export function savings(run: Run, gs: Guest[]) {
  const naive = gs
    .filter((g) => g.state !== "no" && g.state !== "opted_out")
    .reduce((s, g) => s + 1 + (g.state === "yes" || g.state === "clarifying" ? g.plusOnes : 0), 0);
  const verified = totalHeadcount(currentAllocation(run, gs));
  const plates = Math.max(0, naive - verified);
  return { naive, verified, plates, rupees: plates * run.plateCost, plateCost: run.plateCost };
}

export function stats(run: Run, gs: Guest[]) {
  const alloc = currentAllocation(run, gs);
  const by = (s: string) => alloc.filter((a) => a.status === s).length;
  const replied = gs.filter((g) => g.state !== "invited").length;
  return {
    invited: gs.length,
    replied,
    responseRate: gs.length ? replied / gs.length : 0,
    attending: by("ATTENDING"),
    declined: by("DECLINED"),
    waitlisted: by("WAITLISTED"),
    noReply: by("NO_REPLY"),
    headcount: totalHeadcount(alloc),
    vipsMissing: gs.filter((g) => g.vip && g.state === "invited").length,
    clarifying: gs.filter((g) => g.state === "clarifying").length,
    bounced: gs.filter((g) => g.bounced).length,
  };
}

function allergyRows(run: Run, gs: Guest[]) {
  const alloc = new Map(currentAllocation(run, gs).map((a) => [a.guestId, a]));
  return gs
    .filter((g) => alloc.get(g.guestId)?.status === "ATTENDING")
    .flatMap((g) => g.dietary.filter((d) => ALLERGY_KEYS.has(d.requirement)).map((d) => ({ g, d })));
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function catererCsv(run: Run, gs: Guest[]): string {
  const alloc = currentAllocation(run, gs);
  const diet = dietarySummary(
    gs.map((g) => ({ guestId: g.guestId, name: g.name, vip: g.vip, position: g.position, state: g.state, plusOnes: g.plusOnes, dietary: g.dietary, queuedAt: g.queuedAt })),
    alloc,
  );
  const rows: (string | number)[][] = [
    ["Event", `${run.eventName} [${run.eventId}]`],
    ["Status", run.status === "closed" ? "FINAL" : "PROVISIONAL - RSVPs still open"],
    ["Total plates", totalHeadcount(alloc)],
    ["Venue capacity", run.venueCapacity],
    [],
    ["Dietary requirement", "Plates"],
    ...diet.map((d) => [d.label, d.count]),
    [],
    ["ALLERGIES (safety)", "Guest", "Detail"],
    ...allergyRows(run, gs).map(({ g, d }) => [dietaryLabel(d.requirement), `${g.guestId} ${g.name}`.trim(), d.count > 1 ? `${d.count} people in party` : "1 person"]),
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

export async function catererPdf(run: Run, gs: Guest[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const green = rgb(0.18, 0.36, 0.23);
  const brass = rgb(0.63, 0.49, 0.23);
  let y = 800;
  // y is the top of the next line: drop by this line's own size, then draw on that baseline.
  const line = (text: string, size = 12, font = serif, color = rgb(0.15, 0.15, 0.15), x = 56) => {
    y -= size;
    page.drawText(text.replace(/[^\x20-\x7E]/g, "-"), { x, y, size, font, color });
    y -= 8;
  };
  const alloc = currentAllocation(run, gs);
  const diet = dietarySummary(
    gs.map((g) => ({ guestId: g.guestId, name: g.name, vip: g.vip, position: g.position, state: g.state, plusOnes: g.plusOnes, dietary: g.dietary, queuedAt: g.queuedAt })),
    alloc,
  );
  line("BASIL & BRASS EVENTS", 10, bold, brass);
  line("Catering order", 24, bold, green);
  line(`${run.eventName}  [${run.eventId}]`, 13);
  line(run.status === "closed" ? "Final - RSVPs closed" : "PROVISIONAL - RSVPs are still open", 11, bold, run.status === "closed" ? green : rgb(0.7, 0.2, 0.1));
  y -= 10;
  line(`Total plates: ${totalHeadcount(alloc)}`, 20, bold);
  line(`Venue capacity: ${run.venueCapacity}`, 11);
  y -= 10;
  line("Plates by dietary requirement", 14, bold, green);
  for (const d of diet) {
    y -= 12;
    page.drawText(d.label, { x: 72, y, size: 12, font: serif });
    page.drawText(String(d.count), { x: 380, y, size: 12, font: bold });
    y -= 8;
  }
  y -= 10;
  const allergies = allergyRows(run, gs);
  line("Allergies - safety items", 14, bold, rgb(0.7, 0.2, 0.1));
  if (!allergies.length) line("None reported.", 12, serif, rgb(0.15, 0.15, 0.15), 72);
  for (const { g, d } of allergies) line(`${dietaryLabel(d.requirement)} - ${g.guestId} ${g.name}${d.count > 1 ? ` (${d.count} people)` : ""}`, 12, serif, rgb(0.15, 0.15, 0.15), 72);
  y = 60;
  line("Prepared by Basil & Brass headcount for the host to share with the caterer.", 9, serif, rgb(0.45, 0.45, 0.45));
  return doc.save();
}
