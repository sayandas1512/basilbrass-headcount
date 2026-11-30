import { answer, runContext, type ChatMsg } from "@/lib/assistant";
import { clientIp, json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Help chat for the website. Read-only: it explains the app and, on a board page,
// the live state of that event. Small per-instance rate limit keeps costs bounded.
const hits = new Map<string, number[]>();
const LIMIT = 20; // messages per IP per minute

export async function POST(req: Request) {
  const ip = clientIp(req);
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIMIT) return json({ ok: false, error: "Too many messages. Please wait a minute." }, 429);
  hits.set(ip, [...recent, now]);
  if (hits.size > 5000) hits.clear();

  let body: { messages?: unknown; run_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Send JSON: {\"messages\":[{\"role\":\"user\",\"text\":\"...\"}]}" }, 400);
  }
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages: ChatMsg[] = raw
    .filter((m): m is { role: string; text: string } => !!m && typeof (m as { text?: unknown }).text === "string")
    .map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), text: m.text.slice(0, 1500) }))
    .slice(-12);
  if (!messages.length || messages[messages.length - 1].role !== "user" || !messages[messages.length - 1].text.trim()) {
    return json({ ok: false, error: "Ask a question." }, 400);
  }
  const ctx = typeof body.run_id === "string" ? await runContext(body.run_id) : null;
  const res = await answer(messages, ctx);
  return json({ ok: true, answer: res.text, source: res.source, used_event_context: !!ctx });
}
