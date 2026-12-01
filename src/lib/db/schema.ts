import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  serial,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type DietaryItem = { requirement: string; count: number };

// One uploaded guest list = one run. The same event_id can be uploaded many times;
// every upload gets its own unguessable run id, which is also what reply addresses carry.
export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id").notNull(),
    eventName: text("event_name").notNull(),
    venueCapacity: integer("venue_capacity").notNull(),
    hostEmail: text("host_email").notNull(),
    reminderGapMinutes: real("reminder_gap_minutes").notNull(),
    rsvpWindowMinutes: real("rsvp_window_minutes").notNull(),
    status: text("status").notNull().default("active"), // active | closed | stopped
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    finalReport: text("final_report"),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    fileName: text("file_name"),
    plateCost: integer("plate_cost").notNull().default(1500),
    createdIp: text("created_ip"),
    // Optional: when the event itself happens (India time). Set from the sheet or the board.
    eventStart: timestamp("event_start", { withTimezone: true }),
    eventDurationMinutes: integer("event_duration_minutes"),
    eventVenue: text("event_venue"),
    calendarSeq: integer("calendar_seq").notNull().default(0), // iCalendar SEQUENCE; bumps on every time change
  },
  (t) => [index("runs_event_idx").on(t.eventId)],
);

export const guests = pgTable(
  "guests",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id").notNull(),
    guestId: text("guest_id").notNull(),
    name: text("name").notNull().default(""),
    email: text("email").notNull(),
    vip: boolean("vip").notNull().default(false),
    position: integer("position").notNull(),
    // invited | yes | no | opted_out | clarifying | unclear_final
    state: text("state").notNull().default("invited"),
    plusOnes: integer("plus_ones").notNull().default(0),
    dietary: jsonb("dietary").$type<DietaryItem[]>().notNull().default([]),
    confidence: real("confidence"),
    summary: text("summary"),
    lastReplyText: text("last_reply_text"),
    queuedAt: timestamp("queued_at", { withTimezone: true }), // when their current "yes" was given
    lastReplyAt: timestamp("last_reply_at", { withTimezone: true }),
    remindersSent: integer("reminders_sent").notNull().default(0),
    clarifySent: boolean("clarify_sent").notNull().default(false),
    bounced: boolean("bounced").notNull().default(false),
    // Set once a guest declines or opts out. Never cleared: they are never emailed again.
    doNotEmail: boolean("do_not_email").notNull().default(false),
    finalStatus: text("final_status"), // ATTENDING | DECLINED | WAITLISTED | NO_REPLY
    finalCount: integer("final_count"),
  },
  (t) => [
    index("guests_run_idx").on(t.runId),
    uniqueIndex("guests_run_guest_uq").on(t.runId, t.guestId),
  ],
);

// Outbox + inbox. Every outbound email is a row first (status=pending) with a dedupe key,
// so a retried timer or webhook can never send the same email twice.
export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id"),
    guestPk: integer("guest_pk"),
    direction: text("direction").notNull(), // out | in
    kind: text("kind").notNull(),
    toAddr: text("to_addr").notNull(),
    fromAddr: text("from_addr"),
    replyTo: text("reply_to"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    html: text("html"),
    ics: text("ics"), // iCalendar invite sent with this email, if any
    status: text("status").notNull(), // pending | sending | sent | simulated | failed | received
    providerId: text("provider_id"),
    error: text("error"),
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("messages_run_idx").on(t.runId),
    uniqueIndex("messages_dedupe_uq").on(t.dedupeKey),
    index("messages_provider_idx").on(t.providerId),
  ],
);

export const audit = pgTable(
  "audit",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id"),
    guestPk: integer("guest_pk"),
    type: text("type").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_run_idx").on(t.runId)],
);

export const uploads = pgTable("uploads", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull(),
  ok: boolean("ok").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Webhook deliveries already handled (Resend retries deliveries).
export const processedWebhooks = pgTable("processed_webhooks", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Run = typeof runs.$inferSelect;
export type Guest = typeof guests.$inferSelect;
export type Message = typeof messages.$inferSelect;
