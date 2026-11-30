import { describe, it, expect } from "vitest";
import { interpretReply, isOptOut, ruleInterpret, stripQuoted } from "@/lib/rsvp/interpret";

// These run without GEMINI_API_KEY, so they exercise the rule-based fallback path.
describe("reply cleaning", () => {
  it("drops quoted history", () => {
    const t = "Yes, coming with my wife\n\nOn Mon, 30 Nov 2026 at 10:00, Basil & Brass <rsvp@x.com> wrote:\n> You're invited";
    expect(stripQuoted(t)).toBe("Yes, coming with my wife");
  });
  it("drops mobile signatures", () => {
    expect(stripQuoted("No sorry\nSent from my iPhone")).toBe("No sorry");
  });
});

describe("opt-out", () => {
  for (const s of ["STOP", "please unsubscribe me", "Don't email me again", "leave me alone", "remove me from this list", "mail mat karo"])
    it(`detects "${s}"`, () => expect(isOptOut(s)).toBe(true));
  for (const s of ["Yes I'll come", "Can't stop thinking about the menu, yes!", "no"])
    it(`ignores "${s}"`, () => expect(isOptOut(s)).toBe(false));
});

describe("rule-based interpretation", () => {
  const cases: [string, string, number?][] = [
    ["Yes, will bring my wife", "yes", 1],
    ["Count me in!", "yes", 0],
    ["yes + 2", "yes", 2],
    ["Coming with my wife and two kids", "yes", 3],
    ["We are 3", "yes", 2],
    ["Haan, aa raha hoon", "yes", 0],
    ["Sorry, I can't make it", "no"],
    ["Unfortunately I'm travelling that week", "no"],
    ["Not coming", "no"],
    ["nahi aa paunga", "no"],
    ["maybe, let me check", "unclear"],
    ["pakka nahi bata sakta", "unclear"],
    ["What time does it start?", "unclear"],
    ["Yes, bringing family", "unclear"],
    ["Can't wait, see you there!", "yes", 0],
  ];
  for (const [text, intent, plus] of cases) {
    it(`"${text}" -> ${intent}${plus !== undefined ? ` +${plus}` : ""}`, () => {
      const r = ruleInterpret(text);
      expect(r.intent).toBe(intent);
      if (plus !== undefined) expect(r.plusOnes).toBe(plus);
    });
  }

  it("picks up Indian dietary needs", () => {
    const r = ruleInterpret("Yes coming, I'm Jain and allergic to peanuts");
    expect(r.dietary.map((d) => d.requirement).sort()).toEqual(["jain", "nut_allergy"]);
  });

  it("treats an empty reply as unclear", async () => {
    const r = await interpretReply("   ");
    expect(r.intent).toBe("unclear");
  });

  it("marks fallback replies when the AI is unavailable", async () => {
    const r = await interpretReply("Yes, coming alone");
    expect(r.intent).toBe("yes");
    expect(r.flags).toContain("ai_unavailable");
  });
});
