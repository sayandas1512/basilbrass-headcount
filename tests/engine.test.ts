import { describe, it, expect, beforeAll } from "vitest";
import { parseRoster } from "@/lib/roster/parse";
import { startRun, handleReply, tickRun, getRunView } from "@/lib/engine/run";
import { makeXlsx } from "./fixtures";
import type { Run, Guest } from "@/lib/db/schema";

const T0 = new Date("2026-12-01T10:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

let run: Run;
const pk: Record<string, number> = {};

async function view() {
  const v = await getRunView(run.id);
  if (!v) throw new Error("run missing");
  return v;
}
const out = (v: Awaited<ReturnType<typeof view>>, guestId?: string) =>
  v.messages.filter((m) => m.direction === "out" && (guestId ? m.guestPk === pk[guestId] : true));
const guest = (v: Awaited<ReturnType<typeof view>>, id: string) => v.guests.find((g: Guest) => g.guestId === id)!;

describe("end-to-end run (no external services)", () => {
  beforeAll(async () => {
    const buf = await makeXlsx({
      guests: [
        ["G001", "Asha Rao", "asha@example.com", "No"],
        ["G002", "Bilal Khan", "bilal@example.com", "No"],
        ["G003", "Chetan Iyer", "chetan@example.com", "No"],
        ["G004", "Divya Menon", "divya@example.com", "Yes"],
        ["G005", "Esha Patil", "esha@example.com", "No"],
        ["G006", "Farhan Ali", "farhan@example.com", "No"],
        ["G007", "Gauri Shah", "gauri@example.com", "Yes"],
      ],
      event: ["EV-07", "Founders Dinner", 4, "host@example.com", 15, 45],
    });
    const roster = await parseRoster(buf, "t.xlsx");
    expect(roster.ok).toBe(true);
    const res = await startRun(roster, { fileName: "t.xlsx", ip: "test", now: T0 });
    run = res.run;
    const v = await view();
    for (const g of v.guests) pk[g.guestId] = g.id;
  });

  it("emails every guest once with the event tag", async () => {
    const v = await view();
    const invites = out(v).filter((m) => m.kind === "invite");
    expect(invites.length).toBe(7);
    expect(invites.every((m) => m.subject.startsWith("[EV-07]"))).toBe(true);
    expect(invites.every((m) => m.status === "simulated")).toBe(true);
  });

  it("processes replies in guests' own words", async () => {
    expect((await handleReply({ runId: run.id, guestPk: pk.G001, text: "Yes! Will bring my wife. She is vegetarian.", source: "email", at: at(2) })).outcome).toBe("attending_request");
    expect((await handleReply({ runId: run.id, guestPk: pk.G002, text: "Sorry, can't make it", source: "email", at: at(3) })).outcome).toBe("declined");
    expect((await handleReply({ runId: run.id, guestPk: pk.G003, text: "maybe, let me check", source: "email", at: at(4) })).outcome).toBe("clarify_sent");
    expect((await handleReply({ runId: run.id, guestPk: pk.G005, text: "Please stop emailing me", source: "email", at: at(5) })).outcome).toBe("opted_out");
    expect((await handleReply({ runId: run.id, guestPk: pk.G006, text: "Count me in, me + 2", source: "email", at: at(6) })).outcome).toBe("attending_request");
    // VIP replying later still gets seated first.
    expect((await handleReply({ runId: run.id, guestPk: pk.G007, text: "Yes, coming alone", source: "email", at: at(20) })).outcome).toBe("attending_request");
    const v = await view();
    expect(guest(v, "G001")).toMatchObject({ state: "yes", plusOnes: 1 });
    expect(out(v, "G003").filter((m) => m.kind === "clarify").length).toBe(1);
  });

  it("sends at most one clarification, then counts the guest as not attending", async () => {
    expect((await handleReply({ runId: run.id, guestPk: pk.G003, text: "hmm still not sure honestly", source: "email", at: at(10) })).outcome).toBe("still_unclear_counted_not_attending");
    const v = await view();
    expect(out(v, "G003").filter((m) => m.kind === "clarify").length).toBe(1);
  });

  it("reminds only non-repliers, at most twice", async () => {
    await tickRun(run.id, at(16));
    await tickRun(run.id, at(16.5)); // a retried timer must not double-send
    await tickRun(run.id, at(31));
    await tickRun(run.id, at(44));
    const v = await view();
    const reminders = out(v).filter((m) => m.kind.startsWith("reminder"));
    const who = (k: string) => reminders.filter((m) => m.kind === k).map((m) => v.guests.find((g) => g.id === m.guestPk)!.guestId).sort();
    // Everyone except the VIP G004 had already replied when the reminders fell due.
    expect(who("reminder1")).toEqual(["G004"]);
    expect(who("reminder2")).toEqual(["G004"]);
    expect(out(v, "G002").length).toBe(1); // declined: invite only, never again
    expect(out(v, "G005").length).toBe(1); // opted out: invite only
  });

  it("closes the window with the exact report, escalation and waitlist notices", async () => {
    const r = await tickRun(run.id, at(45.2));
    expect(r.status).toBe("closed");
    const v = await view();
    expect(v.run.finalReport).toBe(
      [
        "G001 | ATTENDING | 2",
        "G002 | DECLINED | 0",
        "G003 | DECLINED | 0",
        "G004 | NO_REPLY | 0",
        "G005 | DECLINED | 0",
        "G006 | WAITLISTED | 0",
        "G007 | ATTENDING | 1",
        "",
        "TOTAL HEADCOUNT | 3",
        "",
        "DIETARY REQUIREMENTS",
        "Vegetarian | 1",
        "No dietary requirement | 2",
      ].join("\n"),
    );
    const host = v.messages.filter((m) => m.direction === "out" && m.toAddr === "host@example.com");
    expect(host.map((m) => m.subject)).toEqual(["[EV-07] ESCALATION [G004]", "[EV-07] Final headcount"]);
    expect(out(v, "G006").some((m) => m.kind === "waitlisted")).toBe(true);
    expect(out(v, "G001").some((m) => m.kind === "confirmed")).toBe(true);
    expect(out(v, "G002").length).toBe(1);
  });

  it("is idempotent after close", async () => {
    await tickRun(run.id, at(50));
    const v = await view();
    expect(v.messages.filter((m) => m.subject === "[EV-07] Final headcount").length).toBe(1);
  });

  it("frees seats on a post-close cancellation and promotes the waitlist", async () => {
    const res = await handleReply({ runId: run.id, guestPk: pk.G001, text: "So sorry, we can't come anymore", source: "email", at: at(60) });
    expect(res.outcome).toBe("post_close_update");
    const v = await view();
    expect(guest(v, "G006")).toMatchObject({ finalStatus: "ATTENDING", finalCount: 3 });
    expect(v.run.finalReport).toContain("TOTAL HEADCOUNT | 4");
    expect(v.messages.some((m) => m.subject === "[EV-07] Headcount update")).toBe(true);
    expect(out(v, "G006").some((m) => m.kind === "promoted")).toBe(true);
  });
});
