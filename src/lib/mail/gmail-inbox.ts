import { and, desc, eq, inArray } from "drizzle-orm";
import { config } from "../config";
import { getDb } from "../db";
import { guests as guestsT, messages, processedWebhooks, runs } from "../db/schema";
import { extractEmail } from "./address";

// Replies that land in the sending Gmail inbox.
//
// Every email carries Reply-To: rsvp+<run>.<guest>@REPLY_DOMAIN, and replies there arrive through the
// Resend webhook. Some mail clients (and scripted test mailboxes) ignore Reply-To and answer the
// From address instead, which is the Gmail account we send from. This reads those replies over IMAP
// with the same App Password and feeds them into the same reply pipeline.
//
// - Read-only: the mailbox is opened read-only, so nothing is marked read, moved or deleted.
// - Only mail that answers one of our emails is touched: matched by In-Reply-To/References to the
//   Message-ID we stored when sending (exact run and guest), or else by "[EVENT_ID]" in the subject
//   plus a sender who is a guest of that event. Everything else in the inbox is ignored and not stored.
// - Each Gmail message is handled once (processed_webhooks row "gmail:<Message-ID>").

export type InboxMail = {
  messageId: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
  date: Date;
  refs: string[];
  autoSubmitted: boolean;
};

export type Routed =
  | { kind: "skip"; reason: string }
  | { kind: "bounce"; providerId: string }
  | { kind: "guest"; runId: string; guestPk: number; how: "thread" | "subject" }
  | { kind: "host"; runId: string };

const BOUNCE_FROM = /^(mailer-daemon|postmaster)@/i;

export function normId(id: string): string {
  const t = id.trim().toLowerCase();
  return t.startsWith("<") ? t : `<${t}>`;
}

export function parseRefs(inReplyTo: string | undefined, references: string | string[] | undefined): string[] {
  const raw = [inReplyTo ?? "", ...(Array.isArray(references) ? references : [references ?? ""])].join(" ");
  return [...new Set((raw.match(/<[^<>\s]+>/g) ?? []).map(normId))];
}

export function eventTag(subject: string): string | null {
  return subject.match(/\[([^\]\s][^\]]{0,60})\]/)?.[1]?.trim() ?? null;
}

// Pure first pass: mail we must never treat as a guest reply.
export function precheck(m: InboxMail, self: string, replyDomain: string): string | null {
  const from = extractEmail(m.from);
  if (from === self.toLowerCase()) return "sent by us";
  if (BOUNCE_FROM.test(from)) return null; // handled as a bounce later
  if (m.autoSubmitted) return "auto-reply";
  // Also addressed to our reply address: the Resend webhook already has it.
  if (replyDomain && m.to.some((a) => extractEmail(a).endsWith(`@${replyDomain.toLowerCase()}`))) return "also sent to the reply address";
  if (!m.text.trim()) return "empty";
  return null;
}

export async function routeGmailReply(m: InboxMail, self: string, replyDomain: string): Promise<Routed> {
  const skip = precheck(m, self, replyDomain);
  if (skip) return { kind: "skip", reason: skip };
  const db = await getDb();
  const from = extractEmail(m.from);

  // 1. The thread: In-Reply-To / References point at an email we sent.
  if (m.refs.length) {
    const sent = await db
      .select({ runId: messages.runId, guestPk: messages.guestPk, providerId: messages.providerId })
      .from(messages)
      .where(and(eq(messages.direction, "out"), inArray(messages.providerId, [...m.refs, ...m.refs.map((r) => r.replace(/^<|>$/g, ""))])))
      .orderBy(desc(messages.id))
      .limit(5);
    const hit = sent.find((s) => s.runId);
    if (hit?.runId) {
      if (BOUNCE_FROM.test(from)) return { kind: "bounce", providerId: hit.providerId! };
      if (hit.guestPk) return { kind: "guest", runId: hit.runId, guestPk: hit.guestPk, how: "thread" };
      return { kind: "host", runId: hit.runId };
    }
  }
  if (BOUNCE_FROM.test(from)) return { kind: "skip", reason: "bounce for an email we don't know" };

  // 2. The subject tag plus a sender who is a guest of that event.
  const tag = eventTag(m.subject);
  if (!tag) return { kind: "skip", reason: "not about one of our events" };
  const cands = await db
    .select({ g: guestsT, r: runs })
    .from(guestsT)
    .innerJoin(runs, eq(runs.id, guestsT.runId))
    .where(and(eq(guestsT.email, from), eq(runs.eventId, tag)))
    .orderBy(desc(runs.startedAt))
    .limit(10);
  // The run that was live when the reply was written, else the newest one.
  const pick =
    cands.find((c) => c.r.startedAt <= m.date && (c.r.closedAt ?? c.r.closesAt) >= m.date) ??
    cands.find((c) => c.r.startedAt <= m.date) ??
    cands[0];
  if (!pick) return { kind: "skip", reason: "sender is not a guest of that event" };
  return { kind: "guest", runId: pick.r.id, guestPk: pick.g.id, how: "subject" };
}

// ---------------------------------------------------------------- polling

const HANDLE_BUDGET_MS = 12_000;
const STALE_CLAIM_MS = 3 * 60_000;
let lastPoll = 0;
// Inbox mail that isn't a reply to us: remembered per instance so it isn't downloaded every poll.
const ignored = new Set<string>();
let inFlight: Promise<PollResult> | null = null;

export type PollResult = { ok: boolean; skipped?: string; checked: number; handled: { messageId: string; outcome: string }[]; error?: string; stages?: string[] };
// Step timings of the latest poll, so a slow or stuck step shows up in /api/tick.
let stages: string[] = [];
function stage(name: string, t0: number) {
  stages.push(`${name} ${Date.now() - t0}ms`);
}

export function gmailInboxEnabled(): boolean {
  return Boolean(config.gmailUser() && config.gmailAppPassword()) && process.env.GMAIL_INBOX !== "off";
}

// Throttled per server instance; concurrent callers share one poll.
export async function pollGmailInbox(opts: { maxAgeMs?: number } = {}): Promise<PollResult> {
  if (!gmailInboxEnabled()) return { ok: true, skipped: "gmail not configured", checked: 0, handled: [] };
  if (inFlight) return inFlight;
  if (Date.now() - lastPoll < (opts.maxAgeMs ?? 60_000)) return { ok: true, skipped: "polled recently", checked: 0, handled: [] };
  lastPoll = Date.now();
  stages = [];
  inFlight = withTimeout(pollOnce(), 45_000)
    .then((r) => ({ ...r, stages }))
    .catch((e): PollResult => ({ ok: false, checked: 0, handled: [], error: e instanceof Error ? e.message.slice(0, 200) : "poll failed", stages }))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`inbox poll timed out after ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

async function pollOnce(): Promise<PollResult> {
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const self = config.gmailUser();
  const replyDomain = config.replyDomain();
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: self, pass: config.gmailAppPassword() },
    logger: false,
    connectionTimeout: 8_000,
    greetingTimeout: 5_000,
    socketTimeout: 12_000,
  });
  const handled: PollResult["handled"] = [];
  const sources: { messageId: string; source: Buffer }[] = [];
  let checked = 0;
  const t0 = Date.now();
  client.on("error", () => {}); // reported through the awaited calls instead
  await client.connect();
  stage("connected", t0);
  try {
    await client.mailboxOpen("INBOX", { readOnly: true });
    stage("opened", t0);
    // Last 3 days (plain IMAP SINCE); our own mail, non-replies and non-[EVENT_ID] mail are dropped below.
    const uids = await client.search({ since: new Date(Date.now() - 3 * 86_400_000) }, { uid: true });
    stage(`searched ${uids ? uids.length : 0}`, t0);
    if (!uids || uids.length === 0) return { ok: true, checked: 0, handled };
    const db = await getDb();
    for await (const msg of client.fetch(uids.slice(-200), { uid: true, envelope: true }, { uid: true })) {
      const env = msg.envelope;
      const mid = env?.messageId;
      if (!env || !mid || ignored.has(mid)) continue;
      const sender = env.from?.[0]?.address ?? "";
      if (sender.toLowerCase() === self.toLowerCase()) continue;
      if (!env.inReplyTo && !eventTag(env.subject ?? "") && !BOUNCE_FROM.test(sender)) continue;
      checked++;
      handled.push({ messageId: mid, outcome: `uid:${msg.uid}` });
    }
    // Drop what an earlier poll already handled (queries run after the fetch stream is done).
    if (handled.length) {
      const doneSet = await alreadyHandled(handled.map((h) => `gmail:${normId(h.messageId)}`));
      handled.splice(0, handled.length, ...handled.filter((h) => !doneSet.has(`gmail:${normId(h.messageId)}`)));
    }
    stage(`envelopes, ${checked} candidates, ${handled.length} new`, t0);
    // Download what's new (oldest first, at most 10 a poll), then log out before the slow part.
    const todo = handled.splice(0).slice(0, 10);
    for (const t of todo) {
      const dl = await client.fetchOne(t.outcome.slice(4), { uid: true, source: true }, { uid: true });
      if (dl && dl.source) sources.push({ messageId: t.messageId, source: dl.source });
    }
    stage(`downloaded ${sources.length}`, t0);
  } finally {
    await client.logout().catch(() => client.close());
  }

  // Each reply may take a few seconds (the AI reads it). Stop starting new ones after the budget;
  // the rest are picked up by the next poll, so nothing is ever left half-done.
  const handleStart = Date.now();
  for (const t of sources) {
    if (Date.now() - handleStart > HANDLE_BUDGET_MS) break;
    {
      const parsed = await simpleParser(t.source);
      const header = (name: string) => {
        const v = parsed.headers.get(name);
        return typeof v === "string" ? v : Array.isArray(v) ? v.join(" ") : v ? String(v) : undefined;
      };
      const toList = [parsed.to, parsed.cc]
        .flat()
        .filter(Boolean)
        .flatMap((a) => (a && "value" in a ? a.value.map((v) => v.address ?? "") : []));
      const mail: InboxMail = {
        messageId: t.messageId,
        from: parsed.from?.value?.[0]?.address ?? parsed.from?.text ?? "",
        to: toList,
        subject: parsed.subject ?? "",
        text: parsed.text?.trim() ? parsed.text : htmlToText(typeof parsed.html === "string" ? parsed.html : ""),
        date: parsed.date ?? new Date(),
        refs: parseRefs(header("in-reply-to"), header("references")),
        autoSubmitted: /^(auto-replied|auto-generated)/i.test(header("auto-submitted") ?? "") || /^(bulk|auto_reply|junk)$/i.test(header("precedence") ?? ""),
      };
      const outcome = await handleInboxMail(mail, self, replyDomain);
      if (outcome.startsWith("skipped")) ignored.add(t.messageId);
      handled.push({ messageId: t.messageId, outcome });
    }
  }
  stage(`handled ${handled.length}`, t0);
  return { ok: true, checked, handled };
}

// A claim counts as done once its inbound row exists. A claim with no row that is older than a few
// minutes belongs to a poll that was cut off before it finished: release it so the reply is retried.
async function alreadyHandled(keys: string[]): Promise<Set<string>> {
  const db = await getDb();
  const claims = await db.select().from(processedWebhooks).where(inArray(processedWebhooks.id, keys));
  if (!claims.length) return new Set();
  const rows = await db.select({ p: messages.providerId }).from(messages).where(and(eq(messages.direction, "in"), inArray(messages.providerId, claims.map((c) => c.id))));
  const withRow = new Set(rows.map((r) => r.p));
  const done = new Set<string>();
  for (const c of claims) {
    if (withRow.has(c.id) || Date.now() - c.createdAt.getTime() < STALE_CLAIM_MS) done.add(c.id);
    else await db.delete(processedWebhooks).where(eq(processedWebhooks.id, c.id));
  }
  return done;
}

export async function handleInboxMail(mail: InboxMail, self: string, replyDomain: string): Promise<string> {
  const db = await getDb();
  const key = `gmail:${normId(mail.messageId)}`;
  const route = await routeGmailReply(mail, self, replyDomain);
  if (route.kind === "skip") return `skipped: ${route.reason}`;
  // Claim it first so two pollers can never apply the same reply twice.
  const fresh = await db.insert(processedWebhooks).values({ id: key }).onConflictDoNothing().returning();
  if (fresh.length === 0) return "already handled";
  try {
    const engine = await import("../engine/run");
    if (route.kind === "bounce") {
      const r = await engine.handleDeliveryEvent(route.providerId, "bounced", "Gmail could not deliver this email (bounce notice in the sending inbox)");
      const [orig] = await db.select({ runId: messages.runId, guestPk: messages.guestPk }).from(messages).where(eq(messages.providerId, route.providerId));
      await db
        .insert(messages)
        .values({ runId: orig?.runId ?? null, guestPk: orig?.guestPk ?? null, direction: "in", kind: "bounce_notice", toAddr: self, fromAddr: extractEmail(mail.from), subject: mail.subject, body: mail.text.slice(0, 2000), status: "received", providerId: key, dedupeKey: `in:${key}` })
        .onConflictDoNothing();
      return `bounce: ${r.outcome}`;
    }
    if (route.kind === "host") {
      await db
        .insert(messages)
        .values({ runId: route.runId, direction: "in", kind: "host_reply", toAddr: self, fromAddr: extractEmail(mail.from), subject: mail.subject, body: mail.text.slice(0, 8000), status: "received", providerId: key, dedupeKey: `in:${key}` })
        .onConflictDoNothing();
      return "host reply logged";
    }
    const res = await engine.handleReply({
      runId: route.runId,
      guestPk: route.guestPk,
      text: mail.text,
      source: "email",
      inboundRef: key,
      fromAddr: extractEmail(mail.from),
      subject: mail.subject,
      at: mail.date,
    });
    return `${res.outcome} (gmail inbox, matched by ${route.how})`;
  } catch (e) {
    await db.delete(processedWebhooks).where(eq(processedWebhooks.id, key));
    throw e;
  }
}

function htmlToText(html: string): string {
  return html
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "\n")
    .replace(/<div class="gmail_quote[\s\S]*$/i, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}
