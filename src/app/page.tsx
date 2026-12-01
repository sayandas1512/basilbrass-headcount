import UploadPanel from "./UploadPanel";
import { FloatingReplies, ReplyMarquee } from "@/components/HeroFX";

const steps = [
  ["Upload", "The guest list is checked first. If anything is wrong, the host is told exactly what, and no guest is emailed."],
  ["Invite", "Every guest gets one email asking if they're coming, who they're bringing, and any dietary needs, in their own words or with one tap."],
  ["Chase", "Non-repliers get at most two reminders. Unclear replies get one clarifying email. Anyone who declines or opts out is never emailed again."],
  ["Count", "When RSVPs close, seats go to VIPs first, then in reply order. Plus-ones take seats. Nobody over capacity: the rest are waitlisted and told."],
  ["Report", "The host gets one Final headcount email with a line per guest, the total and the dietary counts. Missing VIPs are escalated separately."],
];

export default function Home() {
  return (
    <div>
      {/* ------------------------------------------------------------ hero */}
      <section className="relative isolate flex min-h-[calc(100svh-62px)] items-center overflow-hidden bg-oxblood text-cream">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_120%,rgba(161,122,53,0.35),transparent_60%)]" />
        <FloatingReplies />
        <div className="relative mx-auto w-full max-w-7xl px-5 py-24 text-center">
          <p className="eyebrow !text-brass-soft/80" data-reveal>
            Basil &amp; Brass Events · Pune
          </p>
          <h1 data-split className="display display-xl mt-6 font-serif">
            The right headcount
          </h1>
          <p data-reveal className="mx-auto mt-6 max-w-xl text-base text-cream/75 sm:text-lg">
            Without chasing a single guest. Upload the guest list; we email every guest, read their replies, respect capacity, and send the host one verified
            headcount.
          </p>
          <div data-reveal className="mt-10 flex flex-wrap items-center justify-center gap-3">
            <a href="#upload" className="btn-cream" data-magnetic>
              Upload a guest list <span aria-hidden>↓</span>
            </a>
            <a href="#samples" className="btn-ghost text-cream">
              Try a sample event
            </a>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ upload */}
      <section id="upload" className="scroll-mt-16 bg-paper">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 lg:grid-cols-[1fr_1.05fr] lg:py-28">
          <div>
            <p className="eyebrow" data-reveal>
              For event hosts
            </p>
            <h2 data-split className="display display-lg mt-4 font-serif text-oxblood">
              Upload. We do the chasing.
            </h2>
            <p data-reveal className="mt-6 max-w-lg text-muted">
              Guests answer in their own words: &ldquo;will bring my wife&rdquo;, &ldquo;maybe, let me check&rdquo;, &ldquo;haan, aa raha hoon&rdquo;. We read every
              reply, chase the quiet ones, and turn it into one headcount and dietary summary the caterer can trust.
            </p>
            <div data-reveal className="mt-8 rounded-2xl border border-line p-5 text-xs text-muted">
              <p className="text-[11px] uppercase tracking-[0.18em] text-ink">Input format</p>
              <p className="mt-2">
                <span className="font-mono">Guests</span>: guest_id, name, email, vip · <span className="font-mono">Event</span>: event_id, event_name, venue_capacity,
                host_email, reminder_gap_minutes, rsvp_window_minutes.
              </p>
              <p className="mt-2">
                Automated callers: <span className="font-mono">POST /api/upload</span> with the .xlsx as multipart field <span className="font-mono">file</span>. See{" "}
                <a href="/docs" className="underline">
                  API
                </a>
                .
              </p>
            </div>
          </div>
          {/* Interactive: never hidden behind a scroll animation. */}
          <div>
            <UploadPanel />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ statement */}
      <section className="overflow-hidden bg-night py-24 text-cream lg:py-32">
        <div className="mx-auto max-w-6xl px-5 text-center">
          <p className="eyebrow !text-brass-soft/70" data-reveal>
            The promise
          </p>
          <p data-split className="display display-md mt-6 font-serif">
            One verified headcount, straight to the host. No chasing, no guesswork, no over-ordering.
          </p>
        </div>
        <ReplyMarquee dark />
      </section>

      {/* ------------------------------------------------------------ how it works */}
      <section className="bg-paper">
        <div className="mx-auto max-w-7xl px-5 py-20 lg:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <h2 data-split className="display display-lg font-serif text-oxblood">
              How it works
            </h2>
            <p data-reveal className="max-w-sm text-sm text-muted">
              Five steps, all automatic. Seat maths is deterministic code; the AI only reads replies.
            </p>
          </div>
          <ol data-stagger className="mt-12 border-t border-line">
            {steps.map(([t, d], i) => (
              <li key={t} className="step group grid gap-3 border-b border-line py-7 sm:grid-cols-[110px_1fr_1.3fr] sm:items-baseline sm:gap-8">
                <span className="font-serif text-2xl text-brass">{String(i + 1).padStart(2, "0")}</span>
                <span className="display font-serif text-4xl text-oxblood transition-transform duration-500 group-hover:translate-x-2 sm:text-5xl">{t}</span>
                <span className="text-muted">{d}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------------ closing */}
      <section className="relative overflow-hidden bg-oxblood py-24 text-center text-cream lg:py-32">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-full h-[520px] w-[920px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brass/30 blur-[110px]" />
        <div className="relative mx-auto max-w-5xl px-5">
          <h2 data-split className="display display-lg font-serif">
            Ready for an exact headcount?
          </h2>
          <div data-reveal className="mt-10 flex flex-wrap justify-center gap-3">
            <a href="#upload" className="btn-cream">
              Upload a guest list
            </a>
            <a href="/BasilBrass_Input_Template.xlsx" className="btn-ghost text-cream">
              Download template
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
