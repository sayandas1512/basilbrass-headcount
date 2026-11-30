import { describe, it, expect } from "vitest";
import { allocate, totalHeadcount, type AllocGuest } from "@/lib/engine/allocate";
import { finalReportText, subjects } from "@/lib/engine/report";

const t = (m: number) => new Date(Date.UTC(2026, 10, 30, 10, m));
function g(id: string, state: string, opts: Partial<AllocGuest> = {}): AllocGuest {
  return { guestId: id, name: id, vip: false, position: Number(id.slice(1)), state, plusOnes: 0, dietary: [], queuedAt: state === "yes" ? t(Number(id.slice(1))) : null, ...opts };
}

describe("allocation", () => {
  it("produces the four statuses from the brief", () => {
    const gs = [g("G001", "yes", { plusOnes: 1 }), g("G002", "no"), g("G003", "yes", { queuedAt: t(50) }), g("G004", "invited", { vip: true })];
    const r = allocate(gs, 2);
    expect(r).toEqual([
      { guestId: "G001", status: "ATTENDING", count: 2 },
      { guestId: "G002", status: "DECLINED", count: 0 },
      { guestId: "G003", status: "WAITLISTED", count: 0 },
      { guestId: "G004", status: "NO_REPLY", count: 0 },
    ]);
  });

  it("seats VIPs before earlier non-VIP replies", () => {
    const gs = [g("G001", "yes", { queuedAt: t(1) }), g("G002", "yes", { vip: true, queuedAt: t(30) })];
    const r = allocate(gs, 1);
    expect(r.find((x) => x.guestId === "G002")!.status).toBe("ATTENDING");
    expect(r.find((x) => x.guestId === "G001")!.status).toBe("WAITLISTED");
  });

  it("orders non-VIPs by reply time, not sheet order", () => {
    const gs = [g("G001", "yes", { queuedAt: t(20) }), g("G002", "yes", { queuedAt: t(5) })];
    const r = allocate(gs, 1);
    expect(r[1]).toEqual({ guestId: "G002", status: "ATTENDING", count: 1 });
  });

  it("never splits a party and lets a later smaller party take remaining seats", () => {
    const gs = [g("G001", "yes", { plusOnes: 1, queuedAt: t(1) }), g("G002", "yes", { plusOnes: 2, queuedAt: t(2) }), g("G003", "yes", { queuedAt: t(3) })];
    const r = allocate(gs, 4);
    expect(r.map((x) => x.status)).toEqual(["ATTENDING", "WAITLISTED", "ATTENDING"]);
    expect(totalHeadcount(r)).toBe(3);
  });

  it("never exceeds capacity", () => {
    const gs = Array.from({ length: 50 }, (_, i) => g(`G${String(i + 1).padStart(3, "0")}`, "yes", { plusOnes: i % 3, vip: i % 7 === 0 }));
    const r = allocate(gs, 37);
    expect(totalHeadcount(r)).toBeLessThanOrEqual(37);
  });

  it("counts unclear-after-clarification, clarifying and opted-out as declined", () => {
    const r = allocate([g("G001", "unclear_final"), g("G002", "clarifying"), g("G003", "opted_out")], 10);
    expect(r.map((x) => x.status)).toEqual(["DECLINED", "DECLINED", "DECLINED"]);
  });
});

describe("final report format", () => {
  it("matches the brief exactly", () => {
    const gs = [
      g("G001", "yes", { plusOnes: 1, dietary: [{ requirement: "vegetarian", count: 2 }] }),
      g("G002", "no"),
      g("G003", "yes", { queuedAt: t(59) }),
      g("G004", "invited", { vip: true }),
    ];
    const text = finalReportText(gs, allocate(gs, 2));
    expect(text).toBe(
      ["G001 | ATTENDING | 2", "G002 | DECLINED | 0", "G003 | WAITLISTED | 0", "G004 | NO_REPLY | 0", "", "TOTAL HEADCOUNT | 2", "", "DIETARY REQUIREMENTS", "Vegetarian | 2", "No dietary requirement | 0"].join("\n"),
    );
  });

  it("uses the event tag in every subject", () => {
    expect(subjects.final("EV-01")).toBe("[EV-01] Final headcount");
    expect(subjects.escalation("EV-01", "G004")).toBe("[EV-01] ESCALATION [G004]");
    for (const [k, f] of Object.entries(subjects)) {
      const s = (f as (...a: string[]) => string)("EV-01", "x", "1");
      expect(s.startsWith("[EV-01]"), k).toBe(true);
    }
  });
});
