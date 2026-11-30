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
npm test                                   # 60 tests, must stay green
npx tsc --noEmit && npx eslint src --quiet
npm run eval                               # reply-reader accuracy → src/data/eval-results.json (rerun once GEMINI_API_KEY is set, commit the result)
npx next build && npx next start -p 3100
npx tsx scripts/smoke.ts http://localhost:3100   # black-box grader-style test; run it against the Vercel URL too
```

## Status (30 Nov 2026)
Done and verified locally: all core logic, all exception paths, UI (upload, board, owner view, accuracy, docs, one-tap RSVP), caterer PDF/CSV, 60 tests, smoke test 24/24.

Supabase project created: `basilbrass-headcount` (ref `ejipgrvyvbcvwnpyqwre`, ap-south-1). The DB password must be reset in the dashboard to get the pooler URI.

## Remaining steps
1. Create the public GitHub repo `sayandas1512/basilbrass-headcount`, add it as `origin`, push `main`.
2. Vercel: import the repo (Git integration), region bom1, production protection OFF. Env vars from `.env.example`:
   DATABASE_URL (Supabase pooler, port 6543), APP_URL (production URL), LINK_SECRET (random 32+ chars),
   RESEND_API_KEY, MAIL_DOMAIN (a verified Resend sending domain, not tryforeword.com), REPLY_DOMAIN (Resend receiving domain, can be `<id>.resend.app`), RESEND_WEBHOOK_SECRET,
   GEMINI_API_KEY (+ GEMINI_MODEL: check the current Flash model id), QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY.
3. Resend: webhook → `https://<prod>/api/webhooks/resend` with email.received, email.bounced and email.complained.
4. Check `/api/health` (all green, commit matches GitHub), then `npx tsx scripts/smoke.ts https://<prod>`, then open the link in an incognito window.
5. Real end-to-end test with real inboxes: upload a file with a 2-min gap and a 6-min window, reply from Gmail ("yes, bringing my wife, she's Jain", "maybe", "stop"), let a VIP stay silent, confirm the Final headcount and ESCALATION emails arrive.
6. `npm run eval` with Gemini on; commit `src/data/eval-results.json`.
7. Demo video (Loom/YouTube unlisted, public link): upload → invalid file rejected → board updating as replies land → close → final email + escalation → caterer pack → accuracy page.
