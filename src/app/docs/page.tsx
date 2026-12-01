import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

const Code = ({ children }: { children: React.ReactNode }) => (
  <pre className="mt-2 overflow-x-auto rounded-lg bg-ink p-4 font-mono text-[12.5px] leading-6 text-paper">{children}</pre>
);

export default function Docs() {
  const base = config.appUrl();
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <p className="eyebrow">For automated callers</p>
      <h1 data-split className="mt-1 font-serif text-3xl md:text-4xl">API</h1>
      <p className="mt-2 text-muted">No login. Every response is JSON except the plain-text report. The input is the Basil &amp; Brass .xlsx template.</p>

      <h2 className="mt-8 font-serif text-xl">Upload a guest list</h2>
      <Code>{`curl -F "file=@BasilBrass_Input_Template.xlsx" ${base}/api/upload`}</Code>
      <p className="mt-2 text-sm text-muted">
        Also accepted: any multipart field name, a raw body (<span className="font-mono">--data-binary @file.xlsx</span>), or JSON{" "}
        <span className="font-mono">{`{"file":"<base64>"}`}</span>. Alias: <span className="font-mono">POST /api/events</span>.
      </p>
      <ul className="mt-3 space-y-1 text-sm">
        <li><b>201</b> accepted: <span className="font-mono">run_id</span>, guests, closes_at, links to status and report.</li>
        <li><b>422</b> invalid file: <span className="font-mono">errors[]</span> says exactly what is wrong; nothing is sent to guests; the host is emailed if their address is valid.</li>
        <li><b>400</b> no file · <b>429</b> rate limited · never an unhandled crash.</li>
      </ul>

      <h2 className="mt-8 font-serif text-xl">Check without sending</h2>
      <Code>{`curl -F "file=@guests.xlsx" ${base}/api/validate`}</Code>

      <h2 className="mt-8 font-serif text-xl">Status and final headcount</h2>
      <Code>{`curl ${base}/api/runs/<run_id>          # live status, per-guest statuses, emails sent
curl ${base}/api/runs/<run_id>/report   # text/plain, exactly as emailed (409 while open)`}</Code>
      <Code>{`G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

TOTAL HEADCOUNT | 2

DIETARY REQUIREMENTS
Vegetarian | 1
No dietary requirement | 1`}</Code>

      <h2 className="mt-8 font-serif text-xl">Simulate a guest reply (testing)</h2>
      <Code>{`curl -X POST ${base}/api/runs/<run_id>/reply \\
  -H "content-type: application/json" \\
  -d '{"guest_id":"G001","text":"Yes, will bring my wife. She is vegetarian."}'`}</Code>
      <p className="mt-2 text-sm text-muted">Uses the same reading and rules as an emailed reply. Then close early to get the report immediately:</p>
      <Code>{`curl -X POST ${base}/api/runs/<run_id>/close`}</Code>

      <h2 className="mt-8 font-serif text-xl">Calendar invites (optional)</h2>
      <p className="mt-2 text-sm text-muted">
        Add optional columns to the Event sheet (<span className="font-mono">event_date</span>, <span className="font-mono">event_time</span>,{" "}
        <span className="font-mono">duration_minutes</span>, <span className="font-mono">venue</span>), or set the time later on the board or via the API. The host gets a
        calendar invite straight away; each guest gets one only when their seat is confirmed. Changing the time updates everyone&apos;s entry in place. Without a time,
        nothing changes.
      </p>
      <Code>{`curl -X POST ${base}/api/runs/<run_id>/calendar \\
  -H "content-type: application/json" \\
  -d '{"start":"2027-01-15T19:30","duration_minutes":180,"venue":"JW Marriott, Pune"}'   # India time
curl ${base}/api/runs/<run_id>/calendar   # the event as an .ics file`}</Code>

      <h2 className="mt-8 font-serif text-xl">Emails sent</h2>
      <ul className="mt-2 space-y-1 font-mono text-sm">
        <li>[EV-01] Final headcount</li>
        <li>[EV-01] ESCALATION [G004]</li>
        <li>[EV-01] You&apos;re invited / Reminder / Quick check on your RSVP / Your seat is confirmed / You&apos;re on the waitlist</li>
        <li>[EV-01] Guest list rejected - nothing was sent</li>
        <li>[EV-01] Calendar invite / Time changed (only when an event time is set)</li>
      </ul>
      <p className="mt-3 text-sm text-muted">Health: <a className="underline" href="/api/health">/api/health</a> (includes the deployed commit).</p>
    </div>
  );
}
