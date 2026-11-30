import dataset from "@/data/replies.json";
import type { Interpretation } from "./rsvp/interpret";
import { normaliseKey } from "./rsvp/dietary";

export type Gold = { text: string; intent: string; plus: number; dietary: string[] };
export const GOLD = dataset as Gold[];

export type EvalRow = Gold & { got: { intent: string; plus: number; dietary: string[]; confidence: number; summary: string }; intentOk: boolean; headcountOk: boolean; dietaryOk: boolean };

export type EvalReport = {
  source: string;
  model: string;
  ranAt: string;
  n: number;
  intentAccuracy: number;
  headcountAccuracy: number; // over gold "yes" rows: intent yes AND party size right
  dietaryAccuracy: number; // over gold "yes" rows
  overCounts: number; // said yes/seated when the gold answer was not a yes: the costly error
  rows: EvalRow[];
};

export function score(rows: { gold: Gold; got: Interpretation }[], source: string, model: string): EvalReport {
  const out: EvalRow[] = rows.map(({ gold, got }) => {
    const intentOk = got.intent === gold.intent;
    const headcountOk = gold.intent === "yes" ? got.intent === "yes" && got.plusOnes === gold.plus : got.intent !== "yes";
    const gotDiet = [...new Set(got.dietary.map((d) => normaliseKey(d.requirement)))].sort();
    const dietaryOk = JSON.stringify(gotDiet) === JSON.stringify([...gold.dietary].sort());
    return { ...gold, got: { intent: got.intent, plus: got.plusOnes, dietary: gotDiet, confidence: got.confidence, summary: got.summary }, intentOk, headcountOk, dietaryOk };
  });
  const yes = out.filter((r) => r.intent === "yes");
  return {
    source,
    model,
    ranAt: new Date().toISOString(),
    n: out.length,
    intentAccuracy: out.filter((r) => r.intentOk).length / out.length,
    headcountAccuracy: yes.filter((r) => r.headcountOk).length / Math.max(1, yes.length),
    dietaryAccuracy: yes.filter((r) => r.dietaryOk).length / Math.max(1, yes.length),
    overCounts: out.filter((r) => r.intent !== "yes" && r.got.intent === "yes").length,
    rows: out,
  };
}
