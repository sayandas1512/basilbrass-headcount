// Central place for every environment setting. Nothing else reads process.env directly.
function str(name: string, fallback = ""): string {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : fallback;
}

function num(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  databaseUrl: () => str("DATABASE_URL"),
  appUrl: () =>
    str("APP_URL") ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000"),

  // Email
  resendApiKey: () => str("RESEND_API_KEY"),
  // Optional: send through a Gmail account (App Password) so mail reaches any inbox without
  // a verified domain. Resend still receives the replies (REPLY_DOMAIN + webhook).
  gmailUser: () => str("GMAIL_USER"),
  gmailAppPassword: () => str("GMAIL_APP_PASSWORD").replace(/\s+/g, ""),
  resendWebhookSecret: () => str("RESEND_WEBHOOK_SECRET"),
  // Domain the app sends from AND receives replies on, e.g. rsvp.tryforeword.com
  mailDomain: () => str("MAIL_DOMAIN"),
  // Domain replies are received on. Defaults to MAIL_DOMAIN; can be a Resend-managed
  // <id>.resend.app receiving domain when the sending domain has no inbound MX.
  replyDomain: () => str("REPLY_DOMAIN") || str("MAIL_DOMAIN"),
  mailFromName: () => str("MAIL_FROM_NAME", "Basil & Brass Events"),
  // When true, addresses on reserved test domains (example.com, .test, ...) are logged, not sent.
  simulateReservedDomains: () => str("SIMULATE_RESERVED_DOMAINS", "true") !== "false",

  // AI reply interpretation
  geminiApiKey: () => str("GEMINI_API_KEY"),
  geminiModel: () => str("GEMINI_MODEL", "gemini-3.8-flash"),
  minConfidence: () => num("MIN_CONFIDENCE", 0.6),

  // Timers
  qstashToken: () => str("QSTASH_TOKEN"),
  // Regional QStash endpoint shown in the Upstash console (empty = default).
  qstashUrl: () => str("QSTASH_URL"),
  qstashCurrentSigningKey: () => str("QSTASH_CURRENT_SIGNING_KEY"),
  qstashNextSigningKey: () => str("QSTASH_NEXT_SIGNING_KEY"),
  cronSecret: () => str("CRON_SECRET"),

  // Signs one-tap RSVP links and run-control links.
  linkSecret: () => str("LINK_SECRET", "dev-only-link-secret-change-me"),

  // Guardrails for a public, no-login upload page
  maxGuests: () => num("MAX_GUESTS", 500),
  maxUploadsPerIpPerHour: () => num("MAX_UPLOADS_PER_IP_PER_HOUR", 300),
  maxFileBytes: () => num("MAX_FILE_BYTES", 5 * 1024 * 1024),
  maxPlusOnes: () => num("MAX_PLUS_ONES", 5),

  // Savings estimate default (owner can change per run on the board)
  defaultPlateCost: () => num("DEFAULT_PLATE_COST_INR", 1500),

  commitSha: () => (process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 7),
};
