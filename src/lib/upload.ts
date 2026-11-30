import { parseRoster } from "./roster/parse";
import { rejectUpload, startRun, recordUpload, uploadsInLastHour, boardUrl } from "./engine/run";
import { config } from "./config";
import { json, clientIp, extractFile } from "./http";
import { istTime } from "./mail/templates";
import { timerTimes } from "./scheduler";

/**
 * Shared handler for POST /api/upload, /api/events and /api/validate.
 * Contract: 201 accepted, 422 rejected (nothing sent to guests), 400 no file, 429 rate limited.
 */
export async function handleUpload(req: Request, opts: { dryRun?: boolean } = {}): Promise<Response> {
  const url = new URL(req.url);
  const dryRun = opts.dryRun || ["1", "true", "yes"].includes((url.searchParams.get("dry_run") || url.searchParams.get("dryRun") || "").toLowerCase());
  const ip = clientIp(req);

  try {
    if (!dryRun && (await uploadsInLastHour(ip)) >= config.maxUploadsPerIpPerHour()) {
      return json({ ok: false, status: "rate_limited", errors: [`Too many uploads from this address in the last hour (limit ${config.maxUploadsPerIpPerHour()}). Try again later.`], emails_sent_to_guests: 0 }, 429);
    }

    const file = await extractFile(req);
    if ("error" in file) {
      return json({ ok: false, status: "rejected", errors: [file.error], warnings: [], host_notified: false, emails_sent_to_guests: 0 }, 400);
    }

    const roster = await parseRoster(file.bytes, file.name);

    if (!roster.ok) {
      const notified = dryRun ? { hostNotified: false } : await rejectUpload(roster, file.name);
      if (!dryRun) await recordUpload(ip, false);
      return json(
        {
          ok: false,
          status: "rejected",
          message: "The guest list has problems, so nothing was sent to any guest.",
          event_id: roster.event.eventId || null,
          errors: roster.errors,
          warnings: roster.warnings,
          host_notified: notified.hostNotified,
          host_email: roster.hostEmailValid ? roster.event.hostEmail : null,
          emails_sent_to_guests: 0,
        },
        422,
      );
    }

    const ev = roster.event as Required<typeof roster.event>;
    const preview = {
      event_id: ev.eventId,
      event_name: ev.eventName,
      venue_capacity: ev.venueCapacity,
      host_email: ev.hostEmail,
      reminder_gap_minutes: ev.reminderGapMinutes,
      rsvp_window_minutes: ev.rsvpWindowMinutes,
      guests: roster.guests.length,
      vip_guests: roster.guests.filter((g) => g.vip).length,
      warnings: roster.warnings,
    };

    if (dryRun) {
      const now = new Date();
      const times = timerTimes(now, ev.reminderGapMinutes, ev.rsvpWindowMinutes);
      return json({
        ok: true,
        status: "valid",
        dry_run: true,
        message: "The guest list is valid. Nothing was sent (check-only mode).",
        ...preview,
        guest_list: roster.guests.map((g) => ({ guest_id: g.guestId, name: g.name, email: g.email, vip: g.vip })),
        plan: {
          invites: roster.guests.length,
          reminders_at: times.slice(0, -1).map((t) => istTime(t)),
          closes_at: istTime(times[times.length - 1]),
        },
      });
    }

    const { run, timers, sent } = await startRun(roster, { fileName: file.name, ip });
    await recordUpload(ip, true);
    const base = config.appUrl();
    return json(
      {
        ok: true,
        status: "accepted",
        message: `Invitations are going out to ${roster.guests.length} guest(s). The final headcount goes to ${ev.hostEmail} when RSVPs close.`,
        run_id: run.id,
        ...preview,
        started_at: run.startedAt.toISOString(),
        closes_at: run.closesAt.toISOString(),
        closes_at_ist: istTime(run.closesAt),
        emails: { invites_sent: sent.sent, invites_simulated: sent.simulated, invites_failed: sent.failed },
        timers,
        links: {
          board: boardUrl(run.id),
          status: `${base}/api/runs/${run.id}`,
          report: `${base}/api/runs/${run.id}/report`,
        },
      },
      201,
    );
  } catch (e) {
    console.error("upload failed", e);
    return json(
      {
        ok: false,
        status: "error",
        errors: ["Something went wrong while processing the file. Nothing was sent to guests. Please try again."],
        detail: e instanceof Error ? e.message.slice(0, 300) : undefined,
        emails_sent_to_guests: 0,
      },
      500,
    );
  }
}

export function uploadHelp() {
  return json({
    usage: "POST the Basil & Brass .xlsx template here.",
    accepts: [
      "multipart/form-data with the file in any field (preferably \"file\")",
      "raw body with content-type application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/json {\"file\": \"<base64>\", \"filename\": \"x.xlsx\"}",
    ],
    check_only: "Add ?dry_run=1 (or POST to /api/validate) to validate without sending anything.",
    responses: { 201: "accepted, invitations sent", 422: "invalid file, nothing sent to guests; errors[] explains why", 400: "no file", 429: "rate limited" },
  });
}
