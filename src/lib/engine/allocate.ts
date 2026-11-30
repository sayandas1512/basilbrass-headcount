import type { DietaryItem } from "../db/schema";
import { dietaryLabel } from "../rsvp/dietary";

export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type AllocGuest = {
  guestId: string;
  name: string;
  vip: boolean;
  position: number; // order in the uploaded sheet
  state: string; // invited | yes | no | opted_out | clarifying | unclear_final
  plusOnes: number;
  dietary: DietaryItem[];
  queuedAt: Date | null; // when their current "yes" arrived
};

export type AllocResult = {
  guestId: string;
  status: FinalStatus;
  count: number;
};

// Maps a guest's conversation state to the status they would have if nobody competed for seats.
export function baseStatus(state: string): "WANTS_SEAT" | "DECLINED" | "NO_REPLY" {
  if (state === "yes") return "WANTS_SEAT";
  if (state === "invited") return "NO_REPLY";
  // no, opted_out, clarifying (never answered the clarification), unclear_final
  return "DECLINED";
}

/**
 * Seats guests and their plus-ones against venue capacity.
 * Order: VIPs first, then everyone else, each group in the order they replied "yes".
 * A party is seated whole or not at all; if it doesn't fit, it is waitlisted and
 * later, smaller parties can still take the remaining seats.
 */
export function allocate(guests: AllocGuest[], capacity: number): AllocResult[] {
  const wanting = guests
    .filter((g) => baseStatus(g.state) === "WANTS_SEAT")
    .sort((a, b) => {
      if (a.vip !== b.vip) return a.vip ? -1 : 1;
      const ta = a.queuedAt ? a.queuedAt.getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.queuedAt ? b.queuedAt.getTime() : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.position - b.position;
    });

  const seated = new Map<string, number>();
  let remaining = Math.max(0, Math.floor(capacity));
  for (const g of wanting) {
    const party = 1 + Math.max(0, Math.floor(g.plusOnes));
    if (party <= remaining) {
      seated.set(g.guestId, party);
      remaining -= party;
    }
  }

  return [...guests]
    .sort((a, b) => a.position - b.position)
    .map((g) => {
      const b = baseStatus(g.state);
      if (b === "WANTS_SEAT") {
        const n = seated.get(g.guestId);
        return n !== undefined
          ? { guestId: g.guestId, status: "ATTENDING" as const, count: n }
          : { guestId: g.guestId, status: "WAITLISTED" as const, count: 0 };
      }
      return { guestId: g.guestId, status: b, count: 0 };
    });
}

export function totalHeadcount(results: AllocResult[]): number {
  return results.reduce((s, r) => s + (r.status === "ATTENDING" ? r.count : 0), 0);
}

// Dietary totals over attending people only. "No restrictions" fills the rest so plates add up.
export function dietarySummary(
  guests: AllocGuest[],
  results: AllocResult[],
): { label: string; key: string; count: number }[] {
  const attending = new Map(results.filter((r) => r.status === "ATTENDING").map((r) => [r.guestId, r.count]));
  const counts = new Map<string, number>();
  let peopleWithAny = 0;
  for (const g of guests) {
    const party = attending.get(g.guestId);
    if (!party) continue;
    let maxForGuest = 0;
    for (const d of g.dietary) {
      const c = Math.min(party, Math.max(1, d.count));
      counts.set(d.requirement, (counts.get(d.requirement) ?? 0) + c);
      maxForGuest = Math.max(maxForGuest, c);
    }
    peopleWithAny += maxForGuest;
  }
  const total = totalHeadcount(results);
  const rows = [...counts]
    .map(([key, count]) => ({ key, label: dietaryLabel(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const none = Math.max(0, total - peopleWithAny);
  if (total > 0) rows.push({ key: "none", label: "No dietary requirement", count: none });
  return rows;
}
