import { gmailInboxEnabled } from "@/lib/mail/gmail-inbox";
import { config } from "@/lib/config";
import { dbKind, pingDb } from "@/lib/db";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await pingDb();
  return json({
    ok: db,
    commit: config.commitSha(),
    database: { connected: db, kind: dbKind() },
    email: {
      sending: config.gmailUser() && config.gmailAppPassword() ? `gmail (${config.gmailUser()})` : config.resendApiKey() ? "resend" : "simulated (no RESEND_API_KEY)",
      sending_domain: config.mailDomain() || null,
      reply_domain: config.replyDomain() || null,
      inbound_webhook: Boolean(config.resendWebhookSecret()),
      gmail_inbox: gmailInboxEnabled() ? "imap (replies sent to the Gmail address are read too)" : null,
    },
    ai: config.geminiApiKey() ? `gemini (${config.geminiModel()})` : "rule-based fallback only",
    timers: config.qstashToken() ? "qstash + sweep + lazy" : "lazy + daily cron",
    time: new Date().toISOString(),
  });
}
