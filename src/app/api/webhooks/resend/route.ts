import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { processedWebhooks } from "@/lib/db/schema";
import { handleDeliveryEvent, routeInbound } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

type Event =
  | { type: "email.received"; data: { email_id: string; from: string; to: string[]; received_for?: string[]; subject: string } }
  | { type: "email.bounced"; data: { email_id: string; bounce?: { message?: string; type?: string } } }
  | { type: "email.complained"; data: { email_id: string } }
  | { type: string; data: { email_id?: string } };

export async function POST(req: Request) {
  const payload = await req.text();
  const secret = config.resendWebhookSecret();
  if (!secret) return json({ ok: false, error: "RESEND_WEBHOOK_SECRET is not configured" }, 503);

  const { Resend } = await import("resend");
  const resend = new Resend(config.resendApiKey() || "re_placeholder");
  let event: Event;
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id: req.headers.get("svix-id") ?? "",
        timestamp: req.headers.get("svix-timestamp") ?? "",
        signature: req.headers.get("svix-signature") ?? "",
      },
      webhookSecret: secret,
    }) as unknown as Event;
  } catch {
    return json({ ok: false, error: "invalid signature" }, 401);
  }

  // Resend retries deliveries; handle each one once.
  const deliveryId = req.headers.get("svix-id") ?? `${event.type}:${event.data.email_id}`;
  const db = await getDb();
  const fresh = await db.insert(processedWebhooks).values({ id: deliveryId }).onConflictDoNothing().returning();
  if (fresh.length === 0) return json({ ok: true, duplicate: true });

  try {
    if (event.type === "email.received") {
      const d = (event as Extract<Event, { type: "email.received" }>).data;
      const { data: email, error } = await resend.emails.receiving.get(d.email_id);
      if (error || !email) return json({ ok: false, error: "could not fetch received email" }, 502);
      const text = email.text?.trim() ? email.text : htmlToText(email.html ?? "");
      const to = [...(email.to ?? []), ...(email.received_for ?? []), ...(d.to ?? []), ...(d.received_for ?? [])];
      const res = await routeInbound({ to, from: email.from, subject: email.subject ?? "", text, inboundId: d.email_id, at: new Date(email.created_at) });
      return json({ ok: true, ...res });
    }
    if (event.type === "email.bounced") {
      const d = (event as Extract<Event, { type: "email.bounced" }>).data;
      return json({ ok: true, ...(await handleDeliveryEvent(d.email_id, "bounced", d.bounce?.message || d.bounce?.type || "bounced")) });
    }
    if (event.type === "email.complained") {
      return json({ ok: true, ...(await handleDeliveryEvent(event.data.email_id!, "complained", "marked as spam")) });
    }
    return json({ ok: true, ignored: event.type });
  } catch (e) {
    // Let Resend retry: forget this delivery id.
    const { eq } = await import("drizzle-orm");
    await db.delete(processedWebhooks).where(eq(processedWebhooks.id, deliveryId));
    console.error("webhook failed", e);
    return json({ ok: false, error: "processing failed" }, 500);
  }
}
