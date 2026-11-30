import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { guests, runs } from "@/lib/db/schema";
import { readLinkToken } from "@/lib/tokens";
import { istTime } from "@/lib/mail/templates";

export const dynamic = "force-dynamic";

const DONE: Record<string, string> = {
  attending_request: "Thank you, we've noted you're coming. Seats are confirmed by email when RSVPs close.",
  declined: "Thank you for letting us know. We won't email you about this event again.",
  opted_out: "Done. You won't receive any more emails about this event.",
  post_close_update: "RSVPs had already closed, so we've passed your update to the host.",
  run_stopped: "This invitation is no longer active.",
  invalid: "This link isn't valid. Please reply to the invitation email instead.",
};

export default async function Rsvp({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const { token } = await params;
  const { done } = await searchParams;
  const parsed = readLinkToken(decodeURIComponent(token));
  let guest: typeof guests.$inferSelect | undefined;
  let run: typeof runs.$inferSelect | undefined;
  if (parsed) {
    const db = await getDb();
    [guest] = await db.select().from(guests).where(eq(guests.id, parsed.guestPk));
    if (guest && guest.runId === parsed.runId) [run] = await db.select().from(runs).where(eq(runs.id, parsed.runId));
  }

  const shell = (body: React.ReactNode) => (
    <div className="mx-auto max-w-lg px-5 py-14">
      <div className="rounded-2xl border border-line bg-card p-7">
        <p className="eyebrow">Basil &amp; Brass Events</p>
        {body}
      </div>
    </div>
  );

  if (!parsed || !guest || !run) return shell(<p className="mt-3">{DONE.invalid}</p>);
  if (done) return shell(<><h1 className="mt-2 font-serif text-2xl">{run.eventName}</h1><p className="mt-3">{DONE[done] ?? "Thank you, your reply has been recorded."}</p></>);

  const first = guest.name.split(/\s+/)[0] || "there";
  const action = parsed.action;
  const closed = run.status !== "active";

  return shell(
    <>
      <h1 className="mt-2 font-serif text-2xl">{run.eventName}</h1>
      <p className="mt-1 text-sm text-muted">
        Hi {first}. {closed ? "RSVPs have closed; any change goes to the host." : `RSVPs close ${istTime(run.closesAt)}.`}
      </p>
      <form method="POST" action="/api/rsvp" className="mt-6 space-y-4">
        <input type="hidden" name="t" value={decodeURIComponent(token)} />
        {action === "optout" ? (
          <>
            <p>Stop all emails to you about this event?</p>
            <input type="hidden" name="choice" value="optout" />
            <button className="w-full rounded-lg bg-alert px-4 py-3 font-semibold text-white">Yes, stop emailing me</button>
          </>
        ) : action === "no" ? (
          <>
            <p>Confirm you can&apos;t make it? We won&apos;t email you about this event again.</p>
            <input type="hidden" name="choice" value="no" />
            <button className="w-full rounded-lg bg-ink px-4 py-3 font-semibold text-white">Confirm: I can&apos;t make it</button>
          </>
        ) : (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Will you attend?</legend>
              {[
                ["yes", "Yes, just me", action === "yes"],
                ["yes1", "Yes, with guests", action === "yes1" || action === "form"],
                ["no", "Can't make it", false],
              ].map(([v, l, c]) => (
                <label key={String(v)} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
                  <input type="radio" name="choice" value={String(v)} defaultChecked={Boolean(c)} /> {l}
                </label>
              ))}
            </fieldset>
            <label className="block text-sm">
              <span className="font-medium">How many people are you bringing?</span>
              <span className="block text-xs text-muted">Not counting yourself. Each person takes a seat.</span>
              <input type="number" name="plus_ones" min={0} max={20} defaultValue={action === "yes1" ? 1 : 0} className="mt-1 w-24 rounded-md border border-line bg-paper px-2 py-1.5" />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Dietary requirements or allergies</span>
              <span className="block text-xs text-muted">For you and your guests, e.g. &ldquo;I&apos;m Jain, my wife has a nut allergy&rdquo;.</span>
              <textarea name="notes" rows={2} className="mt-1 w-full rounded-md border border-line bg-paper px-2 py-1.5" />
            </label>
            <button className="w-full rounded-lg bg-basil px-4 py-3 font-semibold text-white">Send my RSVP</button>
          </>
        )}
      </form>
    </>,
  );
}
