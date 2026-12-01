import { config } from "../config";

const RESERVED = [/@example\.(com|net|org)$/i, /\.(test|example|invalid|localhost)$/i, /@localhost$/i];

// RFC 2606 / 6761 reserved domains never receive mail. Sending to them only creates bounces.
export function isReservedDomain(email: string): boolean {
  return RESERVED.some((re) => re.test(email.trim()));
}

// Every guest gets a private reply address carrying the run id and guest row id,
// so replies route correctly even when many uploads share the same event ID.
export function guestAddress(runId: string, guestPk: number): string | null {
  const d = config.replyDomain();
  return d ? `rsvp+${runId}.${guestPk}@${d}` : null;
}

export function hostAddress(runId: string): string | null {
  const d = config.replyDomain();
  return d ? `rsvp+${runId}.host@${d}` : null;
}

// The From address must be on the verified sending domain. When replies land on the same
// domain we use the routing address as From too (some mail apps ignore Reply-To).
export function fromFor(routing: string | null): string {
  const send = config.mailDomain();
  if (routing && send && routing.endsWith(`@${send}`)) return routing;
  return genericFrom();
}

export function genericFrom(): string {
  if (config.gmailUser() && config.gmailAppPassword()) return config.gmailUser();
  const d = config.mailDomain();
  return d ? `rsvp@${d}` : "onboarding@resend.dev";
}

export function displayFrom(addr: string): string {
  return `${config.mailFromName()} <${addr}>`;
}

export function parseRoutingAddress(addr: string): { runId: string; target: number | "host" } | null {
  const m = addr.toLowerCase().match(/rsvp\+([a-z0-9]+)\.([a-z0-9]+)@/);
  if (!m) return null;
  if (m[2] === "host") return { runId: m[1], target: "host" };
  const n = Number(m[2]);
  return Number.isInteger(n) ? { runId: m[1], target: n } : null;
}

export function extractEmail(s: string): string {
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().toLowerCase();
}
