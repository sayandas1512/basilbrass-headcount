import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config";

export function newRunId(): string {
  // 12 chars of lowercase base32: safe inside an email local part, unguessable enough for a URL.
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", config.linkSecret()).update(payload).digest("base64url").slice(0, 22);
}

export type LinkAction = "yes" | "yes1" | "no" | "form" | "optout";

// Signed one-tap RSVP link payload: run id, guest row id and the action.
export function makeLinkToken(runId: string, guestPk: number, action: LinkAction): string {
  const payload = `${runId}.${guestPk}.${action}`;
  return `${payload}.${sign(payload)}`;
}

export function readLinkToken(token: string): { runId: string; guestPk: number; action: LinkAction } | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [runId, pk, action, sig] = parts;
  const expected = sign(`${runId}.${pk}.${action}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (!["yes", "yes1", "no", "form", "optout"].includes(action)) return null;
  const guestPk = Number(pk);
  if (!Number.isInteger(guestPk)) return null;
  return { runId, guestPk, action: action as LinkAction };
}
