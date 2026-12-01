# Basil & Brass: Headcount

Upload an event's guest list. The app emails every guest, reads their replies in their own words, chases the quiet ones, respects venue capacity, and sends the host **one verified final headcount with a dietary summary** when RSVPs close. Nobody on the team chases a single guest, and the caterer is never contacted.

Built for the MESA T2 mid-term build (Basil & Brass Events, Pune).

## How the brief is met

| Requirement in the brief | Where it happens |
|---|---|
| Input: one .xlsx, `Guests` + `Event` sheets | `src/lib/roster/parse.ts` (sheet names case-insensitive, hyperlinked email cells, blank rows) |
| Invalid file → host told what's wrong, **nothing sent to guests** | Upload returns `422` with `errors[]`; host emailed `[EV] Guest list rejected` if their address is valid |
| Every guest emailed once: coming? bringing anyone? dietary? | `inviteEmail` in `src/lib/mail/templates.ts` |
| Reminder after the event's gap, **max two** | `tickRun` in `src/lib/engine/run.ts`; each reminder has a unique dedupe key |
| Declined / "leave me alone" → **never emailed again** | `doNotEmail` flag, checked by the single `mailGuest` gate |
| "Maybe"/unclear → **one** clarifying email, still unclear → not attending (DECLINED) | `handleReply` state machine |
| Plus-ones take seats; capacity never exceeded | `allocate()` in `src/lib/engine/allocate.ts` |
| VIPs first, then by reply order; the rest **waitlisted and told** | `allocate()` + `waitlistedEmail` at close |
| Silent VIP at close → not counted, host told **straight away** in `ESCALATION [G004]` | `closeRunTx` sends escalations before the final report |
| `Final headcount` email: `G001 \| ATTENDING \| 2` lines, total incl. plus-ones, dietary counts | `finalReportText()` in `src/lib/engine/report.ts` |
| Every subject starts with `[EVENT_ID]` | `subjects` in `report.ts` (unit-tested for every email type) |
| Never contacts the caterer | No caterer field exists. The caterer pack is a download for the host to forward |

## Decisions where the brief is silent

- A party is seated whole or not at all. If it doesn't fit, it is waitlisted and later, smaller parties can still take the remaining seats.
- Still unclear after the clarification (or no answer to it) is reported as `DECLINED`, since the guest did reply. `NO_REPLY` means they never replied.
- "Reply order" is when the guest's current "yes" arrived. Changing party size keeps their place; changing from no to yes starts a new place.
- A vague follow-up ("what time does it start?") never undoes a clear yes or no.
- Addresses on reserved test domains (`example.com`, `.test`, ...) are logged as **simulated** instead of sent, which protects the sending domain from bounces. Turn off with `SIMULATE_RESERVED_DOMAINS=false`.

## Beyond the brief

- **Live event board** (`/runs/<id>`): each guest's raw reply, how it was read, confidence, every email sent, and an activity log. This is what lets the owner trust the number without checking it.
- **Reads Hinglish and Indian dietary needs**: Jain, eggetarian, no onion or garlic, halal, no beef/pork, with allergies flagged separately as safety items.
- **One-tap RSVP** buttons in every email, behind a confirm page so email link-scanners can't RSVP on a guest's behalf. Free-text replies still work.
- **Changes after close**: a cancellation frees seats, the waitlist is promoted in order, and the host gets `[EV] Headcount update`.
- **Calendar invites** (optional): add `event_date` / `event_time` (and `duration_minutes`, `venue`) to the Event sheet, or set the time in the board's Calendar card. The host gets a calendar invite straight away; each guest gets one only when their seat is confirmed (at close, or when promoted from the waitlist), so nobody unconfirmed or waitlisted has it on their calendar. Changing the time updates everyone's entry in place (same UID, higher SEQUENCE). Declined guests are never emailed. Without a time, behaviour is exactly as before. `src/lib/calendar.ts`, `POST/GET /api/runs/<id>/calendar`.
- **Caterer pack** (PDF/CSV): plates per diet and an allergy list.
- **Check file only** mode: validates and previews without sending anything.
- **Stop button**: halts every pending and future email for a run.
- **Savings estimate** per event and an **owner view** across all events (`/runs`).
- **Accuracy page** (`/accuracy`): a labelled set of 60 replies (English, Hindi, Hinglish, vague answers, opt-outs, prompt-injection attempts) scored with `npm run eval`.
- **Safety**: AI output is schema-validated; low confidence or a rules/AI contradiction goes to clarification instead of being counted; injection sentences are stripped; opt-outs are detected by fixed rules before the AI sees anything; all seat maths is deterministic code.

## Architecture

```
Upload (.xlsx) ──► validate ──► 422 + host email (nothing to guests)
                       │
                       ▼
                 create run ──► outbox ──► Resend (batch)      every email = a row with a dedupe key
                       │
       timers: QStash at gap / 2×gap / close  +  5-min sweep  +  lazy tick on every read
                       │
Guest reply ──► Resend Inbound webhook ──► route by rsvp+<run>.<guest>@ ──► strip quotes ──► opt-out rules
                                                                         ──► Gemini (JSON schema) ⇄ rule fallback
                       │
            close ──► allocate (VIP, reply order, whole parties) ──► ESCALATION ──► Final headcount ──► confirm / waitlist
```

Stack: Next.js 16 (App Router, TypeScript) · Postgres on Supabase via Drizzle (PGlite locally) · Resend (send, inbound, bounce/complaint webhooks) · Gemini Flash · Upstash QStash · Vercel · Vitest.

Each upload gets its own run id, so the same `EV-01` can be uploaded many times without replies crossing over.

## API

See `/docs` on the live app.

```bash
curl -F "file=@BasilBrass_Input_Template.xlsx" $APP/api/upload       # 201 accepted | 422 invalid (nothing sent)
curl -F "file=@guests.xlsx" $APP/api/validate                         # check only
curl $APP/api/runs/<run_id>                                           # live status
curl $APP/api/runs/<run_id>/report                                    # final headcount, text/plain
curl -X POST $APP/api/runs/<run_id>/reply -H 'content-type: application/json' \
     -d '{"guest_id":"G001","text":"yes, bringing my wife"}'          # simulate a reply (testing)
curl -X POST $APP/api/runs/<run_id>/close                             # close early
```

## Run it

```bash
npm install
cp .env.example .env.local   # everything is optional locally
npm run dev                  # embedded Postgres, emails simulated, rule-based reader
npm test                     # 84 unit + end-to-end tests
npm run eval                 # score the reply reader
npx tsx scripts/smoke.ts https://<deployment>   # black-box test, like the grader
```

Production setup:
1. Postgres connection string → `DATABASE_URL`. Tables are created automatically on first use.
2. Resend: verify the sending domain → `MAIL_DOMAIN`, enable receiving → `REPLY_DOMAIN`. Add one webhook to `/api/webhooks/resend` for `email.received`, `email.bounced` and `email.complained` → `RESEND_WEBHOOK_SECRET`.
3. `GEMINI_API_KEY`, the `QSTASH_*` keys and `LINK_SECRET`.
4. Vercel deploys from `main`. The footer and `/api/health` show the commit, so the live app can be matched to the repo.
