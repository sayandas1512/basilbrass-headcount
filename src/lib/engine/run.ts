import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb, type DB } from "../db";
import { audit, guests as guestsT, messages, runs, type Guest, type Run } from "../db/schema";
import type { RosterResult } from "../roster/parse";
import { newRunId } from "../tokens";
import { config } from "../config";
import { enqueue, flushOutbox, recoverStuck, type Outgoing } from "../mail/send";
import { guestAddress, hostAddress, extractEmail, parseRoutingAddress, fromFor } from "../mail/address";
import * as T from "../mail/templates";
import { allocate, totalHeadcount, type AllocGuest, type AllocResult } from "./allocate";
import { finalReportEmailBody, finalReportText, subjects } from "./report";
import { interpretReply, type Interpretation } from "../rsvp/interpret";
import { scheduleRunTimers, timerTimes } from "../scheduler";
import { pollGmailInbox } from "../mail/gmail-inbox";

// Pick up replies that went to the Gmail inbox instead of the reply address. Right before a
// reminder or the close, look again (max 5 s old) so those replies count; otherwise once a minute.
async function checkInbox(run: Pick<Run, "status" | "startedAt" | "closesAt" | "reminderGapMinutes"> | undefined, now: Date) {
  if (!run || run.status !== "active") return;
  const t = now.getTime();
  const gap = run.reminderGapMinutes * 60_000;
  const start = run.startedAt.getTime();
  const near = (at: number) => t >= at && t < at + 120_000;
  const due = t >= run.closesAt.getTime() || near(start + gap) || near(start + 2 * gap);
  const poll = async (maxAgeMs: number) => {
    const r = await pollGmailInbox({ maxAgeMs });
    if (!r.ok) console.error("gmail inbox poll failed:", r.error);
  };
  if (due) return poll(5_000); // must finish first, so those replies count
  // Otherwise never slow the page or API call down: poll after the response is sent.
  try {
    const { after } = await import("next/server");
    after(() => poll(60_000));
  } catch {
    void poll(60_000).catch(() => {}); // outside a request (scripts, tests)
  }
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export function boardUrl(runId: string) {
  return `${config.appUrl()}/runs/${runId}`;
}

async function log(tx: Tx | DB, runId: string | null, guestPk: number | null, type: string, detail: Record<string, unknown> = {}) {
  await tx.insert(audit).values({ runId, guestPk, type, detail });
}

function toAlloc(g: Guest): AllocGuest {
  return {
    guestId: g.guestId,
    name: g.name,
    vip: g.vip,
    position: g.position,
    state: g.state,
    plusOnes: g.plusOnes,
    dietary: g.dietary,
    queuedAt: g.queuedAt,
  };
}

// Guest emails always come from (and reply to) the guest's private routing address.
function guestMail(run: Run, g: Guest, kind: string, email: T.Email, dedupe: string): Outgoing {
  const addr = guestAddress(run.id, g.id);
  return { runId: run.id, guestPk: g.id, kind, to: g.email, from: fromFor(addr), replyTo: addr, email, dedupeKey: dedupe };
}

function hostMail(run: Pick<Run, "id" | "hostEmail">, kind: string, email: T.Email, dedupe: string | null): Outgoing {
  const addr = hostAddress(run.id);
  return { runId: run.id, guestPk: null, kind, to: run.hostEmail, from: fromFor(addr), replyTo: addr, email, dedupeKey: dedupe };
}

// Single gate for every guest email: a declined or opted-out guest is never emailed again.
async function mailGuest(tx: Tx, run: Run, g: Guest, kind: string, email: T.Email, dedupe: string): Promise<boolean> {
  if (g.doNotEmail || g.state === "no" || g.state === "opted_out") {
    await log(tx, run.id, g.id, "email_suppressed", { kind, reason: "guest declined or opted out" });
    return false;
  }
  return enqueue(tx, guestMail(run, g, kind, email, dedupe));
}

// ---------------------------------------------------------------- upload

export async function rejectUpload(result: RosterResult, fileName: string): Promise<{ hostNotified: boolean }> {
  if (!result.hostEmailValid || !result.event.hostEmail) return { hostNotified: false };
  const db = await getDb();
  await enqueue(db, {
    runId: null,
    kind: "rejected",
    to: result.event.hostEmail,
    email: T.rejectedEmail(result.event.eventId ?? "", fileName, result.errors, result.warnings),
    dedupeKey: null,
  });
  await flushOutbox(null);
  return { hostNotified: true };
}

export async function startRun(
  result: RosterResult,
  opts: { fileName: string; ip: string; now?: Date },
): Promise<{ run: Run; timers: { scheduled: number; mode: string }; sent: Awaited<ReturnType<typeof flushOutbox>> }> {
  const ev = result.event as Required<RosterResult["event"]>;
  const now = opts.now ?? new Date();
  const db = await getDb();
  const id = newRunId();
  const closesAt = new Date(now.getTime() + ev.rsvpWindowMinutes * 60_000);

  const run = await db.transaction(async (tx) => {
    const [r] = await tx
      .insert(runs)
      .values({
        id,
        eventId: ev.eventId,
        eventName: ev.eventName,
        venueCapacity: ev.venueCapacity,
        hostEmail: ev.hostEmail,
        reminderGapMinutes: ev.reminderGapMinutes,
        rsvpWindowMinutes: ev.rsvpWindowMinutes,
        status: "active",
        startedAt: now,
        closesAt,
        warnings: result.warnings,
        fileName: opts.fileName,
        plateCost: config.defaultPlateCost(),
        createdIp: opts.ip,
        eventStart: ev.eventStart ?? null,
        eventDurationMinutes: ev.eventStart ? (ev.eventDurationMinutes ?? null) : null,
        eventVenue: ev.eventStart ? (ev.eventVenue ?? null) : null,
      })
      .returning();
    const inserted = await tx
      .insert(guestsT)
      .values(
        result.guests.map((g, i) => ({
          runId: id,
          guestId: g.guestId,
          name: g.name,
          email: g.email,
          vip: g.vip,
          position: i,
        })),
      )
      .returning();
    for (const g of inserted) {
      await mailGuest(tx, r, g, "invite", T.inviteEmail(r, g), `${id}:${g.id}:invite`);
    }
    // The host's calendar entry, when the sheet gave the event time.
    if (r.eventStart) {
      await enqueue(tx, hostMail(r, "calendar", T.hostCalendarEmail(r, boardUrl(id), false), `${id}:hostcal:0`));
    }
    await log(tx, id, null, "run_started", {
      guests: inserted.length,
      vips: inserted.filter((g) => g.vip).length,
      capacity: ev.venueCapacity,
      closesAt: closesAt.toISOString(),
      warnings: result.warnings,
    });
    return r;
  });

  const sent = await flushOutbox(id);
  const timers = await scheduleRunTimers(id, timerTimes(now, ev.reminderGapMinutes, ev.rsvpWindowMinutes));
  await log(db, id, null, "timers_scheduled", timers);
  return { run, timers, sent };
}

// ---------------------------------------------------------------- timers

async function lockRun(tx: Tx, runId: string): Promise<Run | undefined> {
  const [r] = await tx.select().from(runs).where(eq(runs.id, runId)).for("update");
  return r;
}

export async function tickRun(runId: string, now = new Date()): Promise<{ status: string; actions: string[] }> {
  const db = await getDb();
  const actions: string[] = [];
  const [peek] = await db.select().from(runs).where(eq(runs.id, runId));
  await checkInbox(peek, now);
  const status = await db.transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (!run) return "missing";
    if (run.status !== "active") return run.status;

    if (now.getTime() >= run.closesAt.getTime()) {
      await closeRunTx(tx, run, now);
      actions.push("closed");
      return "closed";
    }

    const gs = await tx.select().from(guestsT).where(eq(guestsT.runId, run.id));
    for (let k = 1; k <= 2; k++) {
      const due = run.startedAt.getTime() + k * run.reminderGapMinutes * 60_000;
      if (now.getTime() < due || due >= run.closesAt.getTime()) continue;
      for (const g of gs) {
        if (g.state !== "invited" || g.bounced || g.remindersSent >= k) continue;
        const queued = await mailGuest(tx, run, g, `reminder${k}`, T.reminderEmail(run, g, k), `${run.id}:${g.id}:reminder${k}`);
        await tx.update(guestsT).set({ remindersSent: k }).where(eq(guestsT.id, g.id));
        g.remindersSent = k;
        if (queued) actions.push(`reminder${k}:${g.guestId}`);
      }
    }
    return "active";
  });
  if (actions.length) await flushOutbox(runId);
  return { status, actions };
}

export async function tickAll(now = new Date()) {
  const db = await getDb();
  await recoverStuck();
  // Also catches late replies to events that already closed (they become headcount updates).
  const inbox = await pollGmailInbox();
  if (!inbox.ok) console.error("gmail inbox poll failed:", inbox.error);
  const active = await db.select({ id: runs.id }).from(runs).where(eq(runs.status, "active")).limit(500);
  const results: Record<string, string> = {};
  for (const r of active) {
    try {
      const t = await tickRun(r.id, now);
      results[r.id] = t.status;
    } catch (e) {
      results[r.id] = `error: ${e instanceof Error ? e.message : "unknown"}`;
    }
  }
  const leftovers = await flushOutbox(null); // anything pending from failed earlier flushes
  return { ticked: active.length, results, leftovers, inbox: { checked: inbox.checked, handled: inbox.handled, skipped: inbox.skipped, error: inbox.error, stages: inbox.stages } };
}

// ---------------------------------------------------------------- close

async function closeRunTx(tx: Tx, run: Run, now: Date) {
  const gs = await tx.select().from(guestsT).where(eq(guestsT.runId, run.id)).orderBy(guestsT.position);
  const alloc = allocate(gs.map(toAlloc), run.venueCapacity);
  const byId = new Map(alloc.map((a) => [a.guestId, a]));
  const report = finalReportText(gs.map(toAlloc), alloc);

  for (const g of gs) {
    const a = byId.get(g.guestId)!;
    await tx.update(guestsT).set({ finalStatus: a.status, finalCount: a.count }).where(eq(guestsT.id, g.id));
    g.finalStatus = a.status;
    g.finalCount = a.count;
  }
  await tx.update(runs).set({ status: "closed", closedAt: now, finalReport: report }).where(eq(runs.id, run.id));
  const closed = { ...run, status: "closed", closedAt: now, finalReport: report };

  // 1. VIP escalations first: the host should hear about these straight away.
  for (const g of gs) {
    if (g.vip && g.finalStatus === "NO_REPLY") {
      await enqueue(
        tx,
        hostMail(run, "escalation", T.escalationEmail(run, g, boardUrl(run.id), g.bounced ? "bounced" : "no_reply"), `${run.id}:${g.id}:escalation`),
      );
    }
  }
  // 2. The one final headcount email.
  await enqueue(
    tx,
    hostMail(
      run,
      "final",
      {
        subject: subjects.final(run.eventId),
        text: finalReportEmailBody(run.eventName, run.venueCapacity, report, boardUrl(run.id)),
        html: `<pre style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px;line-height:1.5">${report
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")}</pre><p style="font-family:sans-serif;font-size:12px;color:#777">${run.eventName} - venue capacity ${run.venueCapacity}. Live board: <a href="${boardUrl(run.id)}">${boardUrl(run.id)}</a>. Nothing has been sent to the caterer.</p>`,
      },
      `${run.id}:final`,
    ),
  );
  // 3. Tell guests where they stand.
  let place = 0;
  const waitOrder = waitlistOrder(gs);
  for (const g of gs) {
    if (g.finalStatus === "ATTENDING") {
      await mailGuest(tx, closed, g, "confirmed", T.confirmedEmail(closed, g, g.finalCount ?? 1, g.dietary), `${run.id}:${g.id}:confirmed`);
    }
  }
  for (const g of waitOrder) {
    place++;
    await mailGuest(tx, closed, g, "waitlisted", T.waitlistedEmail(closed, g, place), `${run.id}:${g.id}:waitlisted`);
  }
  await log(tx, run.id, null, "run_closed", {
    headcount: totalHeadcount(alloc),
    attending: alloc.filter((a) => a.status === "ATTENDING").length,
    waitlisted: alloc.filter((a) => a.status === "WAITLISTED").length,
    noReply: alloc.filter((a) => a.status === "NO_REPLY").length,
    escalations: gs.filter((g) => g.vip && g.finalStatus === "NO_REPLY").map((g) => g.guestId),
  });
}

function waitlistOrder(gs: Guest[]): Guest[] {
  return gs
    .filter((g) => g.finalStatus === "WAITLISTED")
    .sort((a, b) => {
      if (a.vip !== b.vip) return a.vip ? -1 : 1;
      return (a.queuedAt?.getTime() ?? 0) - (b.queuedAt?.getTime() ?? 0) || a.position - b.position;
    });
}

export async function closeNow(runId: string, now = new Date()) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (!run || run.status !== "active") return;
    await log(tx, run.id, null, "closed_early", { by: "host from board", at: now.toISOString() });
    await closeRunTx(tx, run, now);
  });
  await flushOutbox(runId);
}

export async function stopRun(runId: string) {
  const db = await getDb();
  const stopped = await db.transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (!run || run.status !== "active") return false;
    await tx.update(runs).set({ status: "stopped", closedAt: new Date() }).where(eq(runs.id, runId));
    await tx.update(messages).set({ status: "cancelled" }).where(and(eq(messages.runId, runId), eq(messages.status, "pending")));
    await enqueue(tx, hostMail(run, "stopped", T.stoppedEmail(run.eventId, run.eventName, boardUrl(run.id)), `${run.id}:stopped`));
    await log(tx, run.id, null, "run_stopped", {});
    return true;
  });
  if (stopped) await flushOutbox(runId);
  return stopped;
}

// ---------------------------------------------------------------- replies

export type ReplyInput = {
  runId: string;
  guestPk: number;
  text: string;
  source: Interpretation["source"] | "email";
  at?: Date;
  interpretation?: Interpretation;
  inboundRef?: string; // provider id, for dedupe
  fromAddr?: string;
  subject?: string;
};

function clarifyReason(i: Interpretation): string {
  if (i.flags.includes("large_party")) return `You mentioned bringing ${i.plusOnes} guests, and we want to be sure we reserve the right number of seats.`;
  if (i.flags.includes("party_size_unclear")) return "We couldn't tell how many people will be coming with you.";
  if (i.flags.includes("empty")) return "Your reply came through empty.";
  return "We couldn't tell for sure whether you'll be attending.";
}

export async function handleReply(input: ReplyInput): Promise<{ outcome: string; interpretation?: Interpretation }> {
  const db = await getDb();
  const at = input.at ?? new Date();
  const [pre] = await db
    .select()
    .from(guestsT)
    .where(and(eq(guestsT.id, input.guestPk), eq(guestsT.runId, input.runId)));
  if (!pre) return { outcome: "unknown_guest" };

  // AI call happens outside the transaction: it can take seconds.
  const interp = input.interpretation ?? (await interpretReply(input.text, pre.name));

  const outcome = await db.transaction(async (tx) => {
    const run = await lockRun(tx, input.runId);
    if (!run) return "unknown_run";
    const [g] = await tx.select().from(guestsT).where(eq(guestsT.id, input.guestPk)).for("update");
    if (!g) return "unknown_guest";

    await tx.insert(messages).values({
      runId: run.id,
      guestPk: g.id,
      direction: "in",
      kind: input.source === "email" || input.source === "ai" || input.source === "rules" ? "reply" : input.source,
      toAddr: guestAddress(run.id, g.id) ?? "app",
      fromAddr: input.fromAddr ?? g.email,
      subject: input.subject ?? `(${input.source})`,
      body: input.text.slice(0, 8000),
      status: "received",
      providerId: input.inboundRef ?? null,
      dedupeKey: input.inboundRef ? `in:${input.inboundRef}` : null,
    }).onConflictDoNothing();
    await log(tx, run.id, g.id, "reply_interpreted", {
      source: interp.source,
      intent: interp.intent,
      plusOnes: interp.plusOnes,
      dietary: interp.dietary,
      confidence: interp.confidence,
      flags: interp.flags,
      summary: interp.summary,
      stateBefore: g.state,
      runStatus: run.status,
    });

    if (run.status === "stopped") return "run_stopped";
    if (run.status === "closed") return afterCloseTx(tx, run, g, interp, input, at);

    const refKey = input.inboundRef ?? `${at.getTime()}`;
    const base = { lastReplyText: input.text.slice(0, 2000), lastReplyAt: at, confidence: interp.confidence, summary: interp.summary };

    switch (interp.intent) {
      case "opt_out":
        await tx.update(guestsT).set({ ...base, state: "opted_out", doNotEmail: true, plusOnes: 0, dietary: [], queuedAt: null }).where(eq(guestsT.id, g.id));
        return "opted_out";
      case "no":
        await tx.update(guestsT).set({ ...base, state: "no", doNotEmail: true, plusOnes: 0, dietary: [], queuedAt: null }).where(eq(guestsT.id, g.id));
        return "declined";
      case "yes": {
        if (interp.flags.includes("large_party") && !g.clarifySent) {
          await tx.update(guestsT).set({ ...base, state: "clarifying", clarifySent: true }).where(eq(guestsT.id, g.id));
          await mailGuest(tx, run, g, "clarify", T.clarifyEmail(run, g, input.text, clarifyReason(interp)), `${run.id}:${g.id}:clarify`);
          return "clarify_sent";
        }
        const queuedAt = g.state === "yes" && g.queuedAt ? g.queuedAt : at;
        await tx
          .update(guestsT)
          .set({ ...base, state: "yes", plusOnes: interp.plusOnes, dietary: interp.dietary, queuedAt })
          .where(eq(guestsT.id, g.id));
        if (input.source === "email" || interp.source === "ai" || interp.source === "rules") {
          await mailGuest(tx, run, { ...g, state: "yes" }, "ack", T.ackEmail(run, g, 1 + interp.plusOnes, interp.dietary), `${run.id}:${g.id}:ack:${refKey}`);
        }
        return "attending_request";
      }
      case "unclear":
      default: {
        // A vague follow-up ("what time does it start?") never undoes a clear answer.
        if (g.state === "yes" || g.state === "no" || g.state === "opted_out") {
          await tx.update(guestsT).set({ lastReplyText: base.lastReplyText, lastReplyAt: at }).where(eq(guestsT.id, g.id));
          return "unclear_followup_ignored";
        }
        if (!g.clarifySent) {
          await tx.update(guestsT).set({ ...base, state: "clarifying", clarifySent: true }).where(eq(guestsT.id, g.id));
          await mailGuest(tx, run, g, "clarify", T.clarifyEmail(run, g, input.text, clarifyReason(interp)), `${run.id}:${g.id}:clarify`);
          return "clarify_sent";
        }
        await tx.update(guestsT).set({ ...base, state: "unclear_final" }).where(eq(guestsT.id, g.id));
        return "still_unclear_counted_not_attending";
      }
    }
  });
  await flushOutbox(input.runId);
  return { outcome, interpretation: interp };
}

// Changes after the final headcount went out: cancellations free seats for the waitlist.
async function afterCloseTx(tx: Tx, run: Run, g: Guest, interp: Interpretation, input: ReplyInput, at: Date): Promise<string> {
  const gs = await tx.select().from(guestsT).where(eq(guestsT.runId, run.id)).orderBy(guestsT.position);
  const me = gs.find((x) => x.id === g.id)!;
  const changes: string[] = [];
  const refKey = input.inboundRef ?? `${at.getTime()}`;
  const label = `${g.guestId}${g.name ? ` (${g.name})` : ""}`;

  const cancelling = interp.intent === "no" || interp.intent === "opt_out";
  if (me.finalStatus === "ATTENDING" && cancelling) {
    changes.push(`${label} cancelled; ${me.finalCount} seat(s) released.`);
    await tx.update(guestsT).set({ state: interp.intent === "no" ? "no" : "opted_out", doNotEmail: true, finalStatus: "DECLINED", finalCount: 0, lastReplyText: input.text.slice(0, 2000), lastReplyAt: at }).where(eq(guestsT.id, me.id));
    me.finalStatus = "DECLINED";
    me.finalCount = 0;
    me.doNotEmail = true;
  } else if (me.finalStatus === "ATTENDING" && interp.intent === "yes" && 1 + interp.plusOnes !== me.finalCount) {
    const used = gs.reduce((s, x) => s + (x.finalStatus === "ATTENDING" ? (x.finalCount ?? 0) : 0), 0);
    const want = 1 + interp.plusOnes;
    const free = run.venueCapacity - used + (me.finalCount ?? 0);
    if (want <= free) {
      changes.push(`${label} changed party size from ${me.finalCount} to ${want}.`);
      await tx.update(guestsT).set({ plusOnes: interp.plusOnes, dietary: interp.dietary, finalCount: want, lastReplyText: input.text.slice(0, 2000), lastReplyAt: at }).where(eq(guestsT.id, me.id));
      me.finalCount = want;
      me.plusOnes = interp.plusOnes;
      me.dietary = interp.dietary;
    } else {
      changes.push(`${label} asked to change party size to ${want}, but only ${free} seat(s) are available for them. Kept at ${me.finalCount}; your call.`);
    }
  } else if (me.finalStatus === "WAITLISTED" && cancelling) {
    changes.push(`${label} withdrew from the waitlist.`);
    await tx.update(guestsT).set({ state: "no", doNotEmail: true, finalStatus: "DECLINED", finalCount: 0, lastReplyAt: at }).where(eq(guestsT.id, me.id));
    me.finalStatus = "DECLINED";
  } else {
    // Late reply from someone who wasn't attending. The count does not change automatically.
    changes.push(`Late reply from ${label} (${me.finalStatus}) after RSVPs closed: "${input.text.trim().slice(0, 200)}". Not counted automatically.`);
    if (!me.doNotEmail && interp.intent !== "no" && interp.intent !== "opt_out") {
      await mailGuest(tx, run, me, "late", T.lateEmail(run, me), `${run.id}:${me.id}:late`);
    }
    if (interp.intent === "opt_out" || interp.intent === "no") {
      await tx.update(guestsT).set({ doNotEmail: true }).where(eq(guestsT.id, me.id));
    }
  }

  // Promote from the waitlist into any freed seats, in waitlist order, whole parties only.
  let used = gs.reduce((s, x) => s + (x.finalStatus === "ATTENDING" ? (x.finalCount ?? 0) : 0), 0);
  for (const w of waitlistOrder(gs)) {
    const party = 1 + w.plusOnes;
    if (used + party <= run.venueCapacity) {
      used += party;
      w.finalStatus = "ATTENDING";
      w.finalCount = party;
      await tx.update(guestsT).set({ finalStatus: "ATTENDING", finalCount: party }).where(eq(guestsT.id, w.id));
      await mailGuest(tx, run, w, "promoted", T.promotedEmail(run, w, party), `${run.id}:${w.id}:promoted`);
      changes.push(`${w.guestId}${w.name ? ` (${w.name})` : ""} moved from the waitlist to ATTENDING (${party}).`);
    }
  }

  const alloc: AllocResult[] = gs.map((x) => ({ guestId: x.guestId, status: (x.finalStatus ?? "NO_REPLY") as AllocResult["status"], count: x.finalCount ?? 0 }));
  const report = finalReportText(gs.map(toAlloc), alloc);
  await tx.update(runs).set({ finalReport: report }).where(eq(runs.id, run.id));
  await enqueue(tx, hostMail(run, "update", T.updateEmail(run.eventId, changes, report, boardUrl(run.id)), `${run.id}:update:${refKey}`));
  await log(tx, run.id, g.id, "post_close_change", { changes });
  return "post_close_update";
}

// ---------------------------------------------------------------- inbound routing

export async function routeInbound(mail: {
  to: string[];
  from: string;
  subject: string;
  text: string;
  inboundId: string;
  at?: Date;
}): Promise<{ outcome: string; runId?: string; guestId?: string }> {
  const db = await getDb();
  const fromEmail = extractEmail(mail.from);

  // 1. Private routing address (rsvp+<run>.<guest>@domain).
  for (const addr of mail.to) {
    const r = parseRoutingAddress(addr);
    if (!r) continue;
    if (r.target === "host") {
      await db.insert(messages).values({ runId: r.runId, direction: "in", kind: "host_reply", toAddr: addr, fromAddr: fromEmail, subject: mail.subject, body: mail.text.slice(0, 8000), status: "received", providerId: mail.inboundId, dedupeKey: `in:${mail.inboundId}` }).onConflictDoNothing();
      await log(db, r.runId, null, "host_reply", { from: fromEmail, subject: mail.subject });
      return { outcome: "host_reply_logged", runId: r.runId };
    }
    const [g] = await db.select().from(guestsT).where(and(eq(guestsT.runId, r.runId), eq(guestsT.id, r.target)));
    if (g) {
      const res = await handleReply({ runId: r.runId, guestPk: g.id, text: mail.text, source: "email", inboundRef: mail.inboundId, fromAddr: fromEmail, subject: mail.subject, at: mail.at });
      return { outcome: res.outcome, runId: r.runId, guestId: g.guestId };
    }
  }

  // 2. Fallback: match the sender against guests of the most recent runs, preferring the event tag in the subject.
  const tagMatch = mail.subject.match(/\[([^\]]+)\]/);
  const candidates = await db
    .select({ g: guestsT, r: runs })
    .from(guestsT)
    .innerJoin(runs, eq(runs.id, guestsT.runId))
    .where(eq(guestsT.email, fromEmail))
    .orderBy(desc(runs.startedAt))
    .limit(20);
  const pick =
    candidates.find((c) => c.r.status === "active" && tagMatch && c.r.eventId === tagMatch[1]) ??
    candidates.find((c) => c.r.status === "active") ??
    candidates.find((c) => tagMatch && c.r.eventId === tagMatch[1]) ??
    candidates[0];
  if (pick) {
    const res = await handleReply({ runId: pick.r.id, guestPk: pick.g.id, text: mail.text, source: "email", inboundRef: mail.inboundId, fromAddr: fromEmail, subject: mail.subject, at: mail.at });
    return { outcome: `${res.outcome} (matched by sender)`, runId: pick.r.id, guestId: pick.g.guestId };
  }

  await db.insert(messages).values({ runId: null, direction: "in", kind: "unmatched", toAddr: mail.to.join(", "), fromAddr: fromEmail, subject: mail.subject, body: mail.text.slice(0, 8000), status: "received", providerId: mail.inboundId, dedupeKey: `in:${mail.inboundId}` }).onConflictDoNothing();
  return { outcome: "unmatched" };
}

// Bounces and spam complaints reported by Resend for an email we sent.
export async function handleDeliveryEvent(providerId: string, type: "bounced" | "complained", detail: string) {
  const db = await getDb();
  const [m] = await db.select().from(messages).where(eq(messages.providerId, providerId));
  if (!m || !m.runId || !m.guestPk) return { outcome: "no_matching_message" };
  const runId = m.runId;
  const guestPk = m.guestPk;
  await db.transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (!run) return;
    const [g] = await tx.select().from(guestsT).where(eq(guestsT.id, guestPk));
    if (!g) return;
    await tx.update(messages).set({ status: type, error: detail }).where(eq(messages.id, m.id));
    if (type === "bounced") {
      await tx.update(guestsT).set({ bounced: true }).where(eq(guestsT.id, g.id));
      if (run.status === "active") {
        await enqueue(tx, hostMail(run, "delivery", T.deliveryProblemEmail(run.eventId, g, detail, boardUrl(run.id)), `${run.id}:${g.id}:bounce`));
      }
    } else {
      // A spam complaint means "stop emailing me".
      await tx.update(guestsT).set({ doNotEmail: true, ...(run.status === "active" && g.state === "invited" ? { state: "opted_out" } : {}) }).where(eq(guestsT.id, g.id));
    }
    await log(tx, run.id, g.id, `email_${type}`, { detail });
  });
  await flushOutbox(runId);
  return { outcome: type };
}

// ---------------------------------------------------------------- reads

export async function getRunView(runId: string) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return null;
  const gs = await db.select().from(guestsT).where(eq(guestsT.runId, runId)).orderBy(guestsT.position);
  const msgs = await db.select().from(messages).where(eq(messages.runId, runId)).orderBy(messages.id);
  const events = await db.select().from(audit).where(eq(audit.runId, runId)).orderBy(audit.id);
  return { run, guests: gs, messages: msgs, events };
}

export function provisional(gs: Guest[], capacity: number) {
  return allocate(gs.map(toAlloc), capacity);
}

// ---------------------------------------------------------------- calendar

export type EventTimeInput = { start: Date; durationMinutes: number; venue: string | null };

export function validateEventTime(i: EventTimeInput, now = new Date()): string | null {
  if (!(i.start instanceof Date) || isNaN(i.start.getTime())) return "Give the event start as a date and time.";
  if (i.start.getTime() < now.getTime()) return "The event start is in the past.";
  if (i.start.getTime() > now.getTime() + 2 * 365 * 24 * 3600_000) return "The event start is more than two years away.";
  if (!Number.isFinite(i.durationMinutes) || i.durationMinutes < 15 || i.durationMinutes > 24 * 60) return "Duration must be between 15 and 1440 minutes.";
  if (i.venue && i.venue.length > 200) return "Venue must be 200 characters or fewer.";
  return null;
}

/**
 * Set or change when the event happens. The host always gets their calendar entry; guests
 * with a confirmed seat get theirs (first invite, or the same entry moved). Guests whose
 * seats are not confirmed yet get it at close. Declined / opted-out guests are never emailed.
 */
export async function setEventTime(
  runId: string,
  input: EventTimeInput,
  now = new Date(),
): Promise<{ ok: true; changed: boolean; sequence: number; guestsUpdated: number } | { ok: false; error: string; status: number }> {
  const err = validateEventTime(input, now);
  if (err) return { ok: false, error: err, status: 400 };
  const db = await getDb();
  const venue = input.venue?.replace(/[\r\n]+/g, ", ").trim() || null;
  const duration = Math.round(input.durationMinutes);
  const res = await db.transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (!run) return { ok: false as const, error: "Run not found.", status: 404 };
    if (run.status === "stopped") return { ok: false as const, error: "This run was stopped, so no calendar invites are sent.", status: 409 };
    const same =
      run.eventStart?.getTime() === input.start.getTime() && run.eventDurationMinutes === duration && (run.eventVenue ?? null) === venue;
    if (same) return { ok: true as const, changed: false, sequence: run.calendarSeq, guestsUpdated: 0 };

    const hadTime = Boolean(run.eventStart);
    const sequence = hadTime ? run.calendarSeq + 1 : run.calendarSeq;
    await tx.update(runs).set({ eventStart: input.start, eventDurationMinutes: duration, eventVenue: venue, calendarSeq: sequence }).where(eq(runs.id, run.id));
    const updated: Run = { ...run, eventStart: input.start, eventDurationMinutes: duration, eventVenue: venue, calendarSeq: sequence };

    let guestsUpdated = 0;
    if (run.status === "closed") {
      const gs = await tx.select().from(guestsT).where(eq(guestsT.runId, run.id)).orderBy(guestsT.position);
      for (const g of gs) {
        if (g.finalStatus !== "ATTENDING") continue;
        const queued = await mailGuest(tx, updated, g, "calendar", T.guestTimeChangedEmail(updated, g, g.finalCount ?? 1, hadTime), `${run.id}:${g.id}:cal:${sequence}`);
        if (queued) guestsUpdated++;
      }
    }
    await enqueue(tx, hostMail(updated, "calendar", T.hostCalendarEmail(updated, boardUrl(run.id), hadTime, run.status === "closed" ? guestsUpdated : null), `${run.id}:hostcal:${sequence}`));
    await log(tx, run.id, null, hadTime ? "event_time_changed" : "event_time_set", {
      start: input.start.toISOString(),
      durationMinutes: duration,
      venue,
      sequence,
      guestsUpdated,
    });
    return { ok: true as const, changed: true, sequence, guestsUpdated };
  });
  if (res.ok && res.changed) await flushOutbox(runId);
  return res;
}

export async function setPlateCost(runId: string, cost: number) {
  const db = await getDb();
  await db.update(runs).set({ plateCost: Math.max(0, Math.round(cost)) }).where(eq(runs.id, runId));
}

export async function listRuns(limit = 100) {
  const db = await getDb();
  return db.select().from(runs).orderBy(desc(runs.startedAt)).limit(limit);
}

export async function guestsForRuns(ids: string[]) {
  if (!ids.length) return [];
  const db = await getDb();
  return db.select().from(guestsT).where(inArray(guestsT.runId, ids));
}

export async function uploadsInLastHour(ip: string): Promise<number> {
  const db = await getDb();
  const { uploads } = await import("../db/schema");
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(uploads)
    .where(and(eq(uploads.ip, ip), sql`${uploads.createdAt} > now() - interval '1 hour'`));
  return r?.n ?? 0;
}

export async function recordUpload(ip: string, ok: boolean) {
  const db = await getDb();
  const { uploads } = await import("../db/schema");
  await db.insert(uploads).values({ ip, ok });
}

export { lte };
