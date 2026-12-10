@AGENTS.md

# Basil & Brass Headcount: context for Claude Code

MESA T2 mid-term build. The brief is in `docs/BRIEF.md`. A script, not a person, grades it: it uploads the .xlsx template to the live app and checks the response. Read README.md for the requirement → code map.

## Grading rubric (100 marks)
- Link opens without errors or a login wall (10). **Never add auth. Vercel deployment protection must be off for production.**
- Case tests pass end to end (20), output as expected (15), exceptions handled without crashing (15).
- Demo video (20), public GitHub repo (10), Vercel runs the same code as the repo (10). Deploy via Git integration only, never CLI uploads.

## Hard rules from the brief (do not break)
- Final email subject `[EVENT_ID] Final headcount`; body lines exactly `G001 | ATTENDING | 2`; statuses ATTENDING / DECLINED / WAITLISTED / NO_REPLY; then `TOTAL HEADCOUNT | n`, then dietary counts.
- Silent VIP at close → separate `[EVENT_ID] ESCALATION [G004]`, not counted.
- Every subject starts with `[EVENT_ID]`. Invalid file → host told, nothing to guests. Max 2 reminders, 1 clarification. Declined or opted-out guests are never emailed again (the `mailGuest` gate + `doNotEmail`). Never contact the caterer.
- All seat maths is deterministic code (`src/lib/engine/allocate.ts`). The AI only reads replies.

## Decisions already taken (confirmed defaults)
- Party seated whole or waitlisted; later smaller parties can still fill seats.
- Unclear after clarification (or no answer to it) → DECLINED.
- Reserved test domains (example.com, .test) → emails logged as `simulated`, not sent.
- No Foreword resources: do NOT use tryforeword.com or the Foreword Supabase project.

## Stack and layout
Next.js 16 App Router (cacheComponents OFF, pages use `dynamic = "force-dynamic"`; read `node_modules/next/dist/docs` before changing Next APIs) · Drizzle over postgres.js (Supabase transaction pooler, `prepare:false`) with PGlite fallback when DATABASE_URL is empty · Gmail SMTP send (nodemailer, App Password) with Resend fallback · Resend inbound + bounce/complaint webhooks · Gemini via `@google/genai` with zod-checked JSON · Upstash QStash timers · Vitest.

- `src/lib/roster/parse.ts`: xlsx validation (errors block, warnings don't)
- `src/lib/rsvp/interpret.ts`: quote stripping, injection guard, opt-out rules, Gemini + rule fallback
- `src/lib/engine/run.ts`: start, tick (reminders/close), replies state machine, post-close changes, inbound routing, bounces
- `src/lib/engine/allocate.ts`, `report.ts`: seating and the exact report text
- `src/lib/mail/*`: outbox with dedupe keys (`send.ts`: Gmail path when GMAIL_USER + GMAIL_APP_PASSWORD are set, else Resend), templates, routing addresses `rsvp+<run>.<guestPk>@REPLY_DOMAIN`
- `src/lib/calendar.ts`: .ics builder (UTC times, CRLF, 75-octet folding), Google Calendar link, event date/time parsing (India time). Optional Event-sheet columns event_date, event_time, event_start, duration_minutes, venue; unreadable or past values are warnings, never errors. `setEventTime` in run.ts; `/api/runs/[id]/calendar` (POST set/change, GET .ics). Guests are booked only when their seat is confirmed; time changes re-send with SEQUENCE+1 through the mailGuest gate. No time = no calendar emails (graded behaviour unchanged).
- `src/lib/scheduler.ts`: QStash per-run timers + 5-min sweeper; every read also "lazy ticks"
- Schema bootstrap SQL lives in `src/lib/db/index.ts` (keep in sync with `schema.ts`; no migrations step)

## Commands
```bash
npm test                                   # 93 tests, must stay green
npx tsc --noEmit && npx eslint src --quiet
npx tsx scripts/qa-edge.ts https://basilbrass-headcount-cyan.vercel.app   # 67 edge cases: messy spreadsheets, tricky replies, seating corners
npm run eval                               # reply-reader accuracy → src/data/eval-results.json (rerun once GEMINI_API_KEY is set, commit the result)
npx next build && npx next start -p 3100
npx tsx scripts/smoke.ts http://localhost:3100   # black-box grader-style test; run it against the Vercel URL too
npx tsx scripts/grader.ts https://basilbrass-headcount-cyan.vercel.app   # 116-check acceptance suite incl. ~4 min timer test (--skip-timers to skip)
```

## Email setup (how real mail flows)
- **Sending: Gmail SMTP.** `GMAIL_USER=sayandas1512@gmail.com` + `GMAIL_APP_PASSWORD` (Google App Password "Basil and Brass", needs 2-Step Verification). Mail goes out via smtp.gmail.com:465 as `Basil & Brass Events <sayandas1512@gmail.com>`, so it reaches any inbox. Limit ~500 recipients/day. Sends 4 at a time within a 20 s budget; leftovers go back to `pending` and a QStash tick continues them. Revoking the App Password stops all real email (the app then falls back to Resend, which only reaches the account owner).
- **Receiving: Resend.** Every email carries `Reply-To: rsvp+<run>.<guestPk>@ceupeso.resend.app` (REPLY_DOMAIN). Resend inbound → webhook `/api/webhooks/resend` (signed, RESEND_WEBHOOK_SECRET; also email.bounced / email.complained) → reply read and applied.
- **Replies sent to the Gmail address (11 Dec 2026):** some clients (incl. the grader's mailbox) ignore Reply-To and answer the From address. `src/lib/mail/gmail-inbox.ts` reads INBOX over IMAP (same App Password, read-only, last 3 days), matches In-Reply-To/References to the Message-ID stored as `messages.provider_id` (else `[EVENT_ID]` subject + guest sender), and calls `handleReply`; Gmail bounce notices go to `handleDeliveryEvent`. Dedupe row `processed_webhooks` id `gmail:<Message-ID>`. Polled from `tickRun` (max 5 s old right before a reminder/close, else once a minute) and `tickAll` (5-min sweep, also catches late replies to closed runs). `GMAIL_INBOX=off` disables it.
- **Why not Resend for sending:** no verified domain; `onboarding@resend.dev` only delivers to the Resend account owner. To switch back: verify a domain in Resend, set MAIL_DOMAIN, unset the GMAIL_* vars.
- `example.com` / `.test` addresses are always logged as `simulated` (SIMULATE_RESERVED_DOMAINS), so test suites never send real mail.
- `/api/health` → `email.sending` shows `gmail (<address>)` when the Gmail path is active.
- Verified 1 Dec 2026 with the official template and real inboxes (Gmail guest + MESA host/silent VIP): invite, reply read via webhook, ack, 2 reminders, ESCALATION, Final headcount, seat confirmation all delivered.

## Status (1 Dec 2026)
Live: https://basilbrass-headcount-cyan.vercel.app (the plain name is taken by another account). Repo: github.com/sayandas1512/basilbrass-headcount, deployed by Vercel Git integration only. **Submitted to the MESA form on 1 Dec 2026; avoid behaviour changes on `main` until graded (every push redeploys production).**
Env set in Vercel: Supabase pooler (aws-1-ap-south-1, 6543), Gmail sending (GMAIL_USER, GMAIL_APP_PASSWORD), Resend (inbound on ceupeso.resend.app + webhook; RESEND_API_KEY kept as fallback sender), Gemini gemini-3.8-flash (thinkingLevel LOW, hedged at 4s, 12s cap), QStash (eu-central-1), MAX_UPLOADS_PER_IP_PER_HOUR=300.
Keep-alive: QStash `basilbrass-sweeper` hits /api/tick every 5 min (queries the DB); QStash `supabase-keepalive` GETs Supabase /auth/v1/health every 12 h; Vercel cron daily. Supabase free tier pauses after 7 days idle.
Verified live: smoke 24/24, grader suite 116/116, edge QA 66-67/67 (a German reply can fall back to clarification when Gemini is slow), real Gmail/MESA end-to-end, eval 96.7% intent / 100% headcount / 100% dietary.
Added: calendar invites (1 Dec 2026, optional event time; host booked at once, guests on seat confirmation); one-click samples on the upload card (public/samples, scripts/make-samples.ts); roster accepts title rows, vertical Event sheets and 'Guest List'/'Event Details' names; board shows AWAITING CLARIFICATION for pending maybes; Ask Basil help chat (/api/chat, read-only, sees the current board), GSAP motion (src/components/Motion.tsx, HeroFX.tsx).
Demo video (3:11, Playwright, captions in a band below the page) is on Google Drive; not in the repo (demo/ is gitignored).

## After grading
- Revoke the Gmail App Password and rotate the Gemini, Resend, QStash and Supabase keys (they were shared in chat), then update Vercel.
- Delete the QStash `supabase-keepalive` schedule if the project no longer needs to stay awake.
