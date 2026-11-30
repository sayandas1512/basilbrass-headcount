import UploadPanel from "./UploadPanel";
import { Orbs, ReplyMarquee } from "@/components/HeroFX";

const steps = [
  ["Upload", "The guest list is checked first. If anything is wrong, the host is told exactly what, and no guest is emailed."],
  ["Invite", "Every guest gets one email asking if they're coming, who they're bringing, and any dietary needs, in their own words or with one tap."],
  ["Chase", "Non-repliers get at most two reminders. Unclear replies get one clarifying email. Anyone who declines or opts out is never emailed again."],
  ["Count", "When RSVPs close, seats go to VIPs first, then in reply order. Plus-ones take seats. Nobody over capacity: the rest are waitlisted and told."],
  ["Report", "The host gets one Final headcount email with a line per guest, the total and the dietary counts. Missing VIPs are escalated separately."],
];

export default function Home() {
  return (
    <div className="relative isolate">
      <Orbs />
      <div className="mx-auto max-w-6xl px-5 py-10 md:py-14">
      <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr]">
        <section>
          <p className="eyebrow" data-reveal>For event hosts</p>
          <h1 data-split className="mt-3 font-serif text-4xl leading-[1.08] text-ink md:text-6xl">
            The right headcount, <span className="text-basil">without chasing a single guest.</span>
          </h1>
          <p data-reveal className="mt-5 max-w-xl text-muted">
            Upload the event&apos;s guest list. We email every guest, read their replies (&ldquo;will bring my wife&rdquo;,
            &ldquo;maybe, let me check&rdquo;, &ldquo;haan, aa raha hoon&rdquo;), chase the quiet ones, respect capacity, and send the
            host one verified headcount with a dietary summary when RSVPs close.
          </p>
          <ol data-stagger className="mt-8 space-y-4">
            {steps.map(([t, d], i) => (
              <li key={t} className="step group flex gap-4">
                <span className="step-dot mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brass-soft font-serif text-sm text-brass transition-colors">{i + 1}</span>
                <div>
                  <p className="font-medium">{t}</p>
                  <p className="text-sm text-muted">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section className="lg:pt-10">
          <div data-reveal>
            <UploadPanel />
          </div>
          <div data-reveal className="mt-4 rounded-xl border border-line bg-card/60 p-4 text-xs text-muted backdrop-blur">
            <p className="font-medium text-ink">Input format</p>
            <p className="mt-1">
              <span className="font-mono">Guests</span>: guest_id, name, email, vip ·{" "}
              <span className="font-mono">Event</span>: event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes.
            </p>
            <p className="mt-2">
              Automated callers: <span className="font-mono">POST /api/upload</span> with the .xlsx as multipart field <span className="font-mono">file</span>. See{" "}
              <a href="/docs" className="underline">API</a>.
            </p>
          </div>
        </section>
      </div>
      <ReplyMarquee />
      </div>
    </div>
  );
}
