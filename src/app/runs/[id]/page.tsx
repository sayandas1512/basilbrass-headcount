import { notFound } from "next/navigation";
import { boardUrl, getRunView, tickRun } from "@/lib/engine/run";
import { currentAllocation, savings, stats } from "@/lib/insights";
import { dietaryLabel, ALLERGY_KEYS } from "@/lib/rsvp/dietary";
import { istTime } from "@/lib/mail/templates";
import { subjects } from "@/lib/engine/report";
import { CountUp, Bar } from "@/components/Motion";
import { AutoRefresh, Countdown, EventTime, PlateCost, RunActions, SimulateReply } from "@/components/RunControls";
import { eventWhen } from "@/lib/mail/templates";
import { googleCalendarLink, toLocalInput, DEFAULT_DURATION_MIN } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  ATTENDING: "bg-basil-soft text-basil",
  DECLINED: "bg-black/5 text-muted",
  WAITLISTED: "bg-brass-soft text-brass",
  NO_REPLY: "bg-alert-soft text-alert",
};

const STATE_LABEL: Record<string, string> = {
  invited: "awaiting reply",
  yes: "said yes",
  no: "declined",
  opted_out: "asked to be left alone",
  clarifying: "clarification sent",
  unclear_final: "still unclear",
};

const EVENT_LABEL: Record<string, string> = {
  run_started: "Run started, invitations queued",
  timers_scheduled: "Timers scheduled",
  reply_interpreted: "Reply read",
  run_closed: "RSVPs closed, final headcount sent",
  closed_early: "Closed early by host",
  run_stopped: "Run stopped",
  post_close_change: "Change after close",
  email_suppressed: "Email suppressed",
  email_bounced: "Email bounced",
  email_complained: "Spam complaint",
  host_reply: "Host replied",
  event_time_set: "Event time set, calendar invites sent",
  event_time_changed: "Event time changed, calendars updated",
};

export default async function Board({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const fromSample = (await searchParams).sample === "1";
  try {
    await tickRun(id);
  } catch {
    /* render what we have */
  }
  const v = await getRunView(id);
  if (!v) notFound();
  const { run, guests, messages, events } = v;
  const alloc = new Map(currentAllocation(run, guests).map((a) => [a.guestId, a]));
  const s = stats(run, guests);
  const sav = savings(run, guests);
  const isFinal = run.status === "closed";
  const outByGuest = new Map<number, typeof messages>();
  for (const m of messages) if (m.guestPk && m.direction === "out") outByGuest.set(m.guestPk, [...(outByGuest.get(m.guestPk) ?? []), m]);
  const hostMails = messages.filter((m) => m.direction === "out" && !m.guestPk);
  const pct = Math.min(100, Math.round((s.headcount / Math.max(1, run.venueCapacity)) * 100));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <AutoRefresh active={run.status === "active"} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">
            [{run.eventId}] · run {run.id}
          </p>
          <h1 data-split className="mt-1 font-serif text-3xl md:text-4xl">{run.eventName}</h1>
          <p className="mt-1 text-sm text-muted">
            Host {run.hostEmail} · started {istTime(run.startedAt)} · {run.status === "active" ? "closes" : "closed"} {istTime(run.closedAt ?? run.closesAt)} · reminders every{" "}
            {run.reminderGapMinutes} min (max 2)
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
              run.status === "active" ? "bg-sky-soft text-sky" : run.status === "closed" ? "bg-basil-soft text-basil" : "bg-alert-soft text-alert"
            }`}
          >
            {run.status === "active" ? "RSVPs open" : run.status === "closed" ? "Final" : "Stopped"} {run.status === "active" && <>· <Countdown to={run.closesAt.toISOString()} status={run.status} /></>}
          </span>
          <RunActions runId={run.id} status={run.status} />
        </div>
      </div>

      {fromSample && run.status === "active" && (
        <div className="mt-4 rounded-xl border border-brass/40 bg-brass-soft/60 p-4 text-sm" id="sample-tip">
          <p className="font-medium text-ink">Sample event: try it in under a minute</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
            <li>
              In <b>Feed a reply</b> (right), send guest replies in plain words, e.g. G001 <i>&ldquo;yes, bringing my wife, she&apos;s Jain&rdquo;</i>, G002{" "}
              <i>&ldquo;maybe&rdquo;</i>, G003 <i>&ldquo;can&apos;t make it&rdquo;</i>, G006 <i>&ldquo;coming with my wife and 2 kids&rdquo;</i>.
            </li>
            <li>
              Press <b>Close RSVPs now</b> to get the Final headcount, the escalation for any silent VIP and the caterer pack.
            </li>
          </ol>
        </div>
      )}

      {run.warnings.length > 0 && (
        <div className="mt-4 rounded-lg border border-brass/30 bg-brass-soft/60 p-3 text-sm">
          <span className="font-medium text-brass">From the upload check: </span>
          {run.warnings.join(" · ")}
        </div>
      )}

      <section data-stagger className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-line bg-card p-4 lg:col-span-2">
          <p className="text-xs uppercase tracking-wider text-muted">{isFinal ? "Final headcount" : "Headcount if RSVPs closed now"}</p>
          <p className="mt-1 font-serif text-4xl tabular">
            <CountUp value={s.headcount} />
            <span className="text-lg text-muted"> / {run.venueCapacity} seats</span>
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/5">
            <Bar pct={pct} className="h-full rounded-full bg-gradient-to-r from-basil to-[#4c8a5a]" />
          </div>
          <p className="mt-2 text-xs text-muted">
            {s.attending} attending · {s.waitlisted} waitlisted · {isFinal ? s.declined : s.declined - s.clarifying} declined{!isFinal && s.clarifying > 0 ? ` · ${s.clarifying} awaiting clarification` : ""} · {s.noReply} no reply
          </p>
        </div>
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted">Replies</p>
          <p className="mt-1 font-serif text-3xl tabular">
            <CountUp value={s.replied} />
            <span className="text-base text-muted">/{s.invited}</span>
          </p>
          <p className="text-xs text-muted">{Math.round(s.responseRate * 100)}% response · {s.clarifying} awaiting clarification</p>
        </div>
        <div className={`rounded-xl border p-4 ${s.vipsMissing ? "border-alert/30 bg-alert-soft/50" : "border-line bg-card"}`}>
          <p className="text-xs uppercase tracking-wider text-muted">VIPs without reply</p>
          <p className="mt-1 font-serif text-3xl tabular"><CountUp value={s.vipsMissing} /></p>
          <p className="text-xs text-muted">{isFinal ? "escalated to the host" : "escalated if still silent at close"}</p>
        </div>
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted">Over-ordering avoided (est.)</p>
          <p className="mt-1 font-serif text-3xl tabular"><CountUp value={sav.rupees} prefix="₹" locale /></p>
          <p className="text-xs text-muted" title="Manual count = everyone who hasn't explicitly declined, plus companions mentioned, with no capacity cut.">
            {sav.plates} plates vs a manual count of {sav.naive}
          </p>
        </div>
      </section>

      <div data-reveal className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="min-w-0">
          {run.finalReport && (
            <div className="mb-6 rounded-xl border border-basil/30 bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="eyebrow">Sent to {run.hostEmail}</p>
                  <p className="font-mono text-sm font-semibold">{subjects.final(run.eventId)}</p>
                </div>
                <div className="flex gap-2 text-sm">
                  <a className="rounded-md border border-line px-3 py-1.5 hover:border-brass" href={`/api/runs/${run.id}/caterer?format=pdf`}>
                    Caterer pack (PDF)
                  </a>
                  <a className="rounded-md border border-line px-3 py-1.5 hover:border-brass" href={`/api/runs/${run.id}/caterer?format=csv`}>
                    CSV
                  </a>
                  <a className="rounded-md border border-line px-3 py-1.5 hover:border-brass" href={`/api/runs/${run.id}/report`}>
                    Raw text
                  </a>
                </div>
              </div>
              <pre id="final-report" className="mt-3 overflow-x-auto rounded-lg bg-paper p-4 font-mono text-[13px] leading-6">{run.finalReport}</pre>
              <p className="mt-2 text-xs text-muted">The caterer pack is for the host to forward. This system never contacts the caterer.</p>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-line bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-3 py-2">Guest</th>
                  <th className="px-3 py-2">{isFinal ? "Final" : "Now"}</th>
                  <th className="px-3 py-2">Party</th>
                  <th className="px-3 py-2">Dietary</th>
                  <th className="px-3 py-2">What they said → how we read it</th>
                  <th className="px-3 py-2">Emails</th>
                </tr>
              </thead>
              <tbody>
                {guests.map((g) => {
                  const a = alloc.get(g.guestId)!;
                  const sent = outByGuest.get(g.id) ?? [];
                  return (
                    <tr key={g.id} className="border-b border-line/60 align-top last:border-0">
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-xs text-muted">{g.guestId}</div>
                        <div className="font-medium">
                          {g.name || g.email} {g.vip && <span className="ml-1 rounded bg-brass px-1.5 py-0.5 text-[10px] font-bold text-white">VIP</span>}
                        </div>
                        <div className="text-xs text-muted">{g.email}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {!isFinal && g.state === "clarifying" ? (
                          <>
                            {/* Still waiting on the one clarifying email: not a decision yet. */}
                            <span className="rounded bg-sky-soft px-2 py-0.5 text-xs font-semibold text-sky">AWAITING CLARIFICATION</span>
                            <div className="mt-1 text-xs text-muted">counts as declined if no clear answer by close</div>
                          </>
                        ) : (
                          <>
                            <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[a.status]}`}>{a.status}</span>
                            <div className="mt-1 text-xs text-muted">{STATE_LABEL[g.state] ?? g.state}</div>
                          </>
                        )}
                        {g.doNotEmail && <div className="text-[11px] text-alert">never email again</div>}
                        {g.bounced && <div className="text-[11px] text-alert">email bounced</div>}
                      </td>
                      <td className="px-3 py-2.5 tabular">{g.state === "yes" ? `1 + ${g.plusOnes}` : "–"}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {g.dietary.length
                          ? g.dietary.map((d) => (
                              <div key={d.requirement} className={ALLERGY_KEYS.has(d.requirement) ? "font-semibold text-alert" : ""}>
                                {dietaryLabel(d.requirement)}
                                {d.count > 1 ? ` ×${d.count}` : ""}
                              </div>
                            ))
                          : "–"}
                      </td>
                      <td className="max-w-[320px] px-3 py-2.5 text-xs">
                        {g.lastReplyText ? (
                          <>
                            <div className="italic text-ink">&ldquo;{g.lastReplyText.slice(0, 160)}&rdquo;</div>
                            <div className="mt-1 text-muted">
                              → {g.summary}
                              {g.confidence !== null && <span className="ml-1 tabular">({Math.round((g.confidence ?? 0) * 100)}% sure)</span>}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted">No reply yet</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted">
                        {sent.map((m) => (
                          <div key={m.id} title={`${m.subject} · ${m.status}${m.error ? ` · ${m.error}` : ""}`}>
                            {m.kind}
                            {m.ics ? " 📅" : ""}
                            {m.status === "simulated" ? "*" : m.status === "failed" ? " ✕" : ""}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">📅 carried a calendar invite. * simulated: test address (e.g. example.com) or email not configured, so it was logged instead of sent.</p>

          <details className="mt-6 rounded-xl border border-line bg-card p-4">
            <summary className="cursor-pointer text-sm font-medium">Emails to the host ({hostMails.length})</summary>
            <ul className="mt-3 space-y-2 text-sm">
              {hostMails.map((m) => (
                <li key={m.id}>
                  <span className="font-mono">{m.subject}</span> <span className="text-xs text-muted">{m.ics ? "· 📅 calendar invite " : ""}· {m.status} · {istTime(m.sentAt ?? m.createdAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        </section>

        <aside className="space-y-5">
          <div className="rounded-xl border border-line bg-card p-4">
            <p className="text-sm font-medium">Feed a reply (testing &amp; demo)</p>
            <p className="mb-3 mt-1 text-xs text-muted">Runs the exact same reading and rules as an emailed reply. Logged as simulated.</p>
            <SimulateReply runId={run.id} guestIds={guests.map((g) => g.guestId)} disabled={run.status === "stopped"} />
          </div>
          <div className="rounded-xl border border-line bg-card p-4" id="calendar">
            <p className="text-sm font-medium">Calendar</p>
            {run.eventStart ? (
              <>
                <p className="mt-1 text-sm">{eventWhen(run.eventStart)}</p>
                <p className="text-xs text-muted">
                  {run.eventDurationMinutes ?? DEFAULT_DURATION_MIN} min{run.eventVenue ? ` · ${run.eventVenue}` : ""}
                  {run.calendarSeq > 0 ? ` · updated ${run.calendarSeq}×` : ""}
                </p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <a className="rounded-md border border-line px-2 py-1 hover:border-brass" href={`/api/runs/${run.id}/calendar`}>
                    Download .ics
                  </a>
                  <a
                    className="rounded-md border border-line px-2 py-1 hover:border-brass"
                    target="_blank"
                    rel="noreferrer"
                    href={googleCalendarLink({
                      start: run.eventStart,
                      durationMinutes: run.eventDurationMinutes ?? DEFAULT_DURATION_MIN,
                      summary: `${run.eventName} [${run.eventId}]`,
                      description: `Live board: ${boardUrl(run.id)}`,
                      location: run.eventVenue,
                    })}
                  >
                    Add to Google Calendar
                  </a>
                </div>
              </>
            ) : (
              <p className="mt-1 text-xs text-muted">Set when the event happens and it goes on everyone&apos;s calendar: the host now, each guest once their seat is confirmed.</p>
            )}
            {run.status !== "stopped" && (
              <EventTime
                runId={run.id}
                start={run.eventStart ? toLocalInput(run.eventStart) : ""}
                duration={run.eventDurationMinutes ?? DEFAULT_DURATION_MIN}
                venue={run.eventVenue ?? ""}
                hasTime={Boolean(run.eventStart)}
                closed={run.status === "closed"}
              />
            )}
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <PlateCost runId={run.id} value={run.plateCost} />
            <p className="mt-2 text-xs text-muted">Used only for the savings estimate.</p>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <p className="text-sm font-medium">Activity</p>
            <ol className="mt-3 space-y-3 text-xs">
              {[...events].reverse().slice(0, 60).map((e) => {
                const g = guests.find((x) => x.id === e.guestPk);
                const d = e.detail as Record<string, unknown>;
                return (
                  <li key={e.id} className="border-l-2 border-line pl-3">
                    <div className="text-muted">{istTime(e.createdAt)}</div>
                    <div>
                      {EVENT_LABEL[e.type] ?? e.type}
                      {g ? ` · ${g.guestId}` : ""}
                    </div>
                    {e.type === "reply_interpreted" && (
                      <div className="text-muted">
                        {String(d.intent)} via {String(d.source)}
                        {Array.isArray(d.flags) && d.flags.length ? ` · ${(d.flags as string[]).join(", ")}` : ""}
                      </div>
                    )}
                    {e.type === "post_close_change" && Array.isArray(d.changes) && <div className="text-muted">{(d.changes as string[]).join(" ")}</div>}
                    {e.type === "timers_scheduled" && <div className="text-muted">{String(d.mode)}</div>}
                  </li>
                );
              })}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
