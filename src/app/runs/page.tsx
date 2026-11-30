import Link from "next/link";
import { listRuns, guestsForRuns, tickAll } from "@/lib/engine/run";
import { savings, stats } from "@/lib/insights";
import { istTime } from "@/lib/mail/templates";

export const dynamic = "force-dynamic";

export default async function Runs() {
  try {
    await tickAll();
  } catch {}
  const runs = await listRuns(100);
  const gs = await guestsForRuns(runs.map((r) => r.id));
  const rows = runs.map((r) => {
    const mine = gs.filter((g) => g.runId === r.id);
    return { r, s: stats(r, mine), sav: savings(r, mine) };
  });
  const closed = rows.filter((x) => x.r.status === "closed");
  const totalSaved = closed.reduce((a, x) => a + x.sav.rupees, 0);
  const guestsHandled = rows.reduce((a, x) => a + x.s.invited, 0);
  const avgResponse = rows.length ? rows.reduce((a, x) => a + x.s.responseRate, 0) / rows.length : 0;
  // A manual tally takes roughly 4 minutes per guest (send, chase, log) by the agency's own process.
  const hoursSaved = Math.round((guestsHandled * 4) / 60);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <p className="eyebrow">Owner view</p>
      <h1 data-split className="mt-1 font-serif text-3xl md:text-4xl">All events</h1>
      <section data-stagger className="mt-6 grid gap-3 sm:grid-cols-4">
        {[
          ["Events run", String(rows.length)],
          ["Guests handled", String(guestsHandled)],
          ["Avg. response rate", `${Math.round(avgResponse * 100)}%`],
          ["Over-ordering avoided (closed events, est.)", `₹${totalSaved.toLocaleString("en-IN")}`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-card p-4">
            <p className="text-xs uppercase tracking-wider text-muted">{k}</p>
            <p className="mt-1 font-serif text-3xl tabular">{v}</p>
          </div>
        ))}
      </section>
      <p className="mt-2 text-xs text-muted">≈ {hoursSaved} executive hours of chasing avoided, at ~4 minutes per guest.</p>

      <div data-reveal className="mt-6 overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2">Event</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Started</th>
              <th className="px-3 py-2">Headcount</th>
              <th className="px-3 py-2">Replies</th>
              <th className="px-3 py-2">VIP gaps</th>
              <th className="px-3 py-2">Saved (est.)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, s, sav }) => (
              <tr key={r.id} className="border-b border-line/60 last:border-0">
                <td className="px-3 py-2.5">
                  <Link href={`/runs/${r.id}`} className="font-medium hover:underline">
                    [{r.eventId}] {r.eventName}
                  </Link>
                  <div className="font-mono text-xs text-muted">{r.id}</div>
                </td>
                <td className="px-3 py-2.5 text-xs uppercase">{r.status}</td>
                <td className="px-3 py-2.5 text-xs text-muted">{istTime(r.startedAt)}</td>
                <td className="px-3 py-2.5 tabular">
                  {s.headcount}/{r.venueCapacity}
                </td>
                <td className="px-3 py-2.5 tabular">
                  {s.replied}/{s.invited}
                </td>
                <td className="px-3 py-2.5 tabular">{s.vipsMissing}</td>
                <td className="px-3 py-2.5 tabular">₹{sav.rupees.toLocaleString("en-IN")}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  No events yet. <Link href="/" className="underline">Upload a guest list</Link>.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
