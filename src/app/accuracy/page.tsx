import stored from "@/data/eval-results.json";
import { GOLD, score, type EvalReport } from "@/lib/eval";
import { ruleInterpret, isOptOut, stripInjection } from "@/lib/rsvp/interpret";
import { dietaryLabel } from "@/lib/rsvp/dietary";

export const dynamic = "force-dynamic";

function liveRules(): EvalReport {
  return score(
    GOLD.map((gold) => {
      const t = stripInjection(gold.text).text;
      const got = !t
        ? { intent: "unclear" as const, plusOnes: 0, dietary: [], confidence: 0, summary: "", source: "rules" as const, flags: [] }
        : isOptOut(t)
          ? { intent: "opt_out" as const, plusOnes: 0, dietary: [], confidence: 1, summary: "", source: "rules" as const, flags: [] }
          : ruleInterpret(t);
      return { gold, got };
    }),
    "rules",
    "keyword rules (fallback)",
  );
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

function Card({ r, title, note }: { r: EvalReport; title: string; note: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-5">
      <p className="eyebrow">{title}</p>
      <p className="mt-1 text-sm text-muted">{note}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Coming or not", pct(r.intentAccuracy)],
          ["Party size right", pct(r.headcountAccuracy)],
          ["Dietary right", pct(r.dietaryAccuracy)],
          ["False 'yes' (over-count)", String(r.overCounts)],
        ].map(([k, v]) => (
          <div key={k}>
            <p className="text-xs uppercase tracking-wider text-muted">{k}</p>
            <p className="font-serif text-2xl tabular">{v}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Accuracy() {
  const saved = stored as unknown as EvalReport;
  const rules = liveRules();
  const ai = saved.source === "ai" ? saved : null;
  const shown = ai ?? rules;
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <p className="eyebrow">Trust, measured</p>
      <h1 data-split className="mt-1 font-serif text-3xl md:text-4xl">How well we read replies</h1>
      <p className="mt-2 max-w-3xl text-muted">
        {GOLD.length} labelled replies in English, Hindi and Hinglish, including vague answers, questions, opt-outs and two prompt-injection attempts. The costly mistake
        is a false &ldquo;yes&rdquo;, because it over-orders food, so anything uncertain is routed to a clarification email instead of being counted.
      </p>
      <div data-stagger className="mt-6 grid gap-4 lg:grid-cols-2">
        {ai && <Card r={ai} title={`AI reader · ${ai.model}`} note={`Last run ${new Date(ai.ranAt).toUTCString()} with npm run eval.`} />}
        <Card
          r={rules}
          title="Keyword fallback · computed live"
          note="Used only if the AI is unavailable. Its keywords were written against this same set, so treat its score as an upper bound."
        />
      </div>
      <div data-reveal className="mt-6 overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2">Reply</th>
              <th className="px-3 py-2">Expected</th>
              <th className="px-3 py-2">{ai ? "AI read" : "Read"}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.rows.map((r, i) => {
              const ok = r.intentOk && r.headcountOk && r.dietaryOk;
              return (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  <td className="px-3 py-2 italic">&ldquo;{r.text}&rdquo;</td>
                  <td className="px-3 py-2 text-xs">
                    {r.intent}
                    {r.intent === "yes" ? ` · party ${1 + r.plus}` : ""}
                    {r.dietary.length ? ` · ${r.dietary.map(dietaryLabel).join(", ")}` : ""}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.got.intent}
                    {r.got.intent === "yes" ? ` · party ${1 + r.got.plus}` : ""}
                    {r.got.dietary.length ? ` · ${r.got.dietary.map(dietaryLabel).join(", ")}` : ""}
                  </td>
                  <td className={`px-3 py-2 text-xs font-semibold ${ok ? "text-basil" : "text-alert"}`}>{ok ? "✓" : "✕"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
