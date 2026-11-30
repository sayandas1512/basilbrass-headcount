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
Next.js 16 App Router (cacheComponents OFF, pages use `dynamic = "force-dynamic"`; read `node_modules/next/dist/docs` before changing Next APIs) · Drizzle over postgres.js (Supabase transaction pooler, `prepare:false`) with PGlite fallback when DATABASE_URL is empty · Resend send + inbound + bounce/complaint webhooks · Gemini via `@google/genai` with zod-checked JSON · Upstash QStash timers · Vitest.

- `src/lib/roster/parse.ts`: xlsx validation (errors block, warnings don't)
- `src/lib/rsvp/interpret.ts`: quote stripping, injection guard, opt-out rules, Gemini + rule fallback
- `src/lib/engine/run.ts`: start, tick (reminders/close), replies state machine, post-close changes, inbound routing, bounces
- `src/lib/engine/allocate.ts`, `report.ts`: seating and the exact report text
- `src/lib/mail/*`: outbox with dedupe keys (`send.ts`), templates, routing addresses `rsvp+<run>.<guestPk>@REPLY_DOMAIN`
- `src/lib/scheduler.ts`: QStash per-run timers + 5-min sweeper; every read also "lazy ticks"
- Schema bootstrap SQL lives in `src/lib/db/index.ts` (keep in sync with `schema.ts`; no migrations step)

## Commands
```bash
npm test                                   # 64 tests, must stay green
npx tsc --noEmit && npx eslint src --quiet
npx tsx scripts/qa-edge.ts https://basilbrass-headcount-cyan.vercel.app   # 67 edge cases: messy spreadsheets, tricky replies, seating corners
npm run eval                               # reply-reader accuracy → src/data/eval-results.json (rerun once GEMINI_API_KEY is set, commit the result)
npx next build && npx next start -p 3100
npx tsx scripts/smoke.ts http://localhost:3100   # black-box grader-style test; run it against the Vercel URL too
npx tsx scripts/grader.ts https://basilbrass-headcount-cyan.vercel.app   # 112-check acceptance suite incl. ~4 min timer test (--skip-timers to skip)
```

## Status (1 Dec 2026)
Live: https://basilbrass-headcount-cyan.vercel.app (the plain name is taken by another account). Repo: github.com/sayandas1512/basilbrass-headcount, deployed by Vercel Git integration only.
Env set in Vercel: Supabase pooler (aws-1-ap-south-1, 6543), Resend (sending from onboarding@resend.dev: only the account owner's inbox receives real mail; inbound on ceupeso.resend.app + webhook), Gemini gemini-3.8-flash (thinkingLevel LOW, hedged at 4s, 12s cap), QStash (eu-central-1), MAX_UPLOADS_PER_IP_PER_HOUR=300.
Verified live: smoke 24/24, grader suite 116/116, edge QA 67/67, real Gmail end-to-end (Final headcount + ESCALATION received), eval 96.7% intent / 100% headcount / 100% dietary.
Added: one-click samples on the upload card (public/samples, scripts/make-samples.ts); roster accepts title rows, vertical Event sheets and 'Guest List'/'Event Details' names; Ask Basil help chat (/api/chat, read-only, sees the current board), GSAP motion (src/components/Motion.tsx, HeroFX.tsx).
Demo video recorded with Playwright (not in the repo: demo/ is gitignored).

## Remaining
- Upload the demo video (YouTube unlisted or Loom) and submit its link.
- Optional: verify a sending domain in Resend so invitations reach any inbox, then set MAIL_DOMAIN.
