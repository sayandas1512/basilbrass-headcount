import { and, eq, inArray, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getDb, type DB } from "../db";
import { messages, type Message } from "../db/schema";
import { config } from "../config";
import { isReservedDomain, displayFrom, genericFrom } from "./address";
import type { Email } from "./templates";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0] | DB;

export type Outgoing = {
  runId: string | null;
  guestPk?: number | null;
  kind: string;
  to: string;
  from?: string | null; // bare address; display name added on send
  replyTo?: string | null;
  email: Email;
  dedupeKey?: string | null;
};

/**
 * Write an email to the outbox. Returns false if an email with the same dedupe key
 * already exists: that is the guarantee that nobody is emailed twice for the same reason.
 */
export async function enqueue(tx: Tx, o: Outgoing): Promise<boolean> {
  const rows = await tx
    .insert(messages)
    .values({
      runId: o.runId,
      guestPk: o.guestPk ?? null,
      direction: "out",
      kind: o.kind,
      toAddr: o.to,
      fromAddr: o.from ?? genericFrom(),
      replyTo: o.replyTo ?? null,
      subject: o.email.subject,
      body: o.email.text,
      html: o.email.html,
      status: "pending",
      dedupeKey: o.dedupeKey ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  return rows.length > 0;
}

let resendClient: import("resend").Resend | null = null;
async function resend() {
  if (!resendClient) {
    const { Resend } = await import("resend");
    resendClient = new Resend(config.resendApiKey());
  }
  return resendClient;
}

function payload(m: Message) {
  return {
    from: displayFrom(m.fromAddr || genericFrom()),
    to: [m.toAddr],
    subject: m.subject,
    text: m.body,
    html: m.html ?? undefined,
    replyTo: m.replyTo ?? undefined,
  };
}

async function mark(db: DB, id: number, status: string, providerId?: string | null, error?: string | null) {
  await db
    .update(messages)
    .set({ status, providerId: providerId ?? null, error: error ?? null, sentAt: new Date() })
    .where(eq(messages.id, id));
}

/**
 * Deliver pending outbox rows. Claims rows atomically (pending -> sending) so two
 * concurrent invocations can't both send the same email.
 */
export async function flushOutbox(runId?: string | null): Promise<{ sent: number; simulated: number; failed: number }> {
  const db = await getDb();
  const claimed = (await db
    .update(messages)
    .set({ status: "sending" })
    .where(
      and(
        eq(messages.status, "pending"),
        eq(messages.direction, "out"),
        runId ? eq(messages.runId, runId) : sql`true`,
      ),
    )
    .returning()) as Message[];

  const stats = { sent: 0, simulated: 0, failed: 0 };
  if (claimed.length === 0) return stats;

  const real: Message[] = [];
  for (const m of claimed) {
    if (config.simulateReservedDomains() && isReservedDomain(m.toAddr)) {
      await mark(db, m.id, "simulated", null, "reserved test domain: not sent");
      stats.simulated++;
    } else if (!config.resendApiKey()) {
      await mark(db, m.id, "simulated", null, "RESEND_API_KEY not set: logged only");
      stats.simulated++;
    } else real.push(m);
  }

  const client = real.length ? await resend() : null;
  // Bulk emails (invites, reminders) go through the batch endpoint: 100 per request.
  for (let i = 0; i < real.length; i += 100) {
    const chunk = real.slice(i, i + 100);
    let batchOk = false;
    if (chunk.length > 2 && client) {
      try {
        const key = createHash("sha256").update(chunk.map((m) => m.id).join(",")).digest("hex").slice(0, 40);
        const { data, error } = await client.batch.send(chunk.map(payload), { idempotencyKey: `b-${key}` });
        if (!error && data?.data?.length === chunk.length) {
          await Promise.all(chunk.map((m, j) => mark(db, m.id, "sent", data.data[j].id)));
          stats.sent += chunk.length;
          batchOk = true;
        }
      } catch {
        batchOk = false;
      }
    }
    if (batchOk || !client) continue;
    // Small sends, or a batch that failed: send one by one so one bad address can't block the rest.
    for (const m of chunk) {
      try {
        const { data, error } = await client.emails.send(payload(m), {
          idempotencyKey: m.dedupeKey ? `m-${createHash("sha256").update(m.dedupeKey).digest("hex").slice(0, 40)}` : undefined,
        });
        if (error || !data) {
          await mark(db, m.id, "failed", null, error?.message ?? "unknown error");
          stats.failed++;
        } else {
          await mark(db, m.id, "sent", data.id);
          stats.sent++;
        }
      } catch (e) {
        await mark(db, m.id, "failed", null, e instanceof Error ? e.message : "send threw");
        stats.failed++;
      }
      await new Promise((r) => setTimeout(r, 120)); // stay under the API rate limit
    }
  }
  return stats;
}

// Rows stuck in "sending" (function killed mid-send) go back to pending after 5 minutes.
export async function recoverStuck() {
  const db = await getDb();
  await db
    .update(messages)
    .set({ status: "pending" })
    .where(and(eq(messages.status, "sending"), sql`${messages.createdAt} < now() - interval '5 minutes'`, sql`${messages.sentAt} is null`));
}

export async function messagesFor(runId: string) {
  const db = await getDb();
  return db.select().from(messages).where(eq(messages.runId, runId)).orderBy(messages.id);
}

export { inArray };
