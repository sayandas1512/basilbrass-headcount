import { config } from "./config";

/**
 * Timers. Three layers, so a run always finishes even if one layer fails:
 *  1. QStash delayed calls at the exact reminder and close times (per run).
 *  2. A QStash schedule every 5 minutes that sweeps all active runs.
 *  3. "Lazy ticks": any request that reads a run (board, status API) advances it first.
 */

function tickUrl(runId?: string) {
  const base = `${config.appUrl()}/api/tick`;
  return runId ? `${base}?run=${encodeURIComponent(runId)}` : base;
}

function publicUrl() {
  return !/localhost|127\.0\.0\.1/.test(config.appUrl());
}

export function timerTimes(startedAt: Date, gapMin: number, windowMin: number): Date[] {
  const start = startedAt.getTime();
  const close = start + windowMin * 60_000;
  const times: number[] = [];
  for (let k = 1; k <= 2; k++) {
    const t = start + k * gapMin * 60_000;
    if (t < close) times.push(t);
  }
  times.push(close + 5_000); // a few seconds after close, so "now >= closesAt" holds
  return times.map((t) => new Date(t));
}

export async function scheduleRunTimers(runId: string, times: Date[]): Promise<{ scheduled: number; mode: string }> {
  if (!config.qstashToken() || !publicUrl()) return { scheduled: 0, mode: "lazy-only" };
  try {
    const { Client } = await import("@upstash/qstash");
    const client = new Client({ token: config.qstashToken(), baseUrl: config.qstashUrl() || undefined });
    let n = 0;
    for (const t of times) {
      await client.publishJSON({
        url: tickUrl(runId),
        body: { runId, at: t.toISOString() },
        notBefore: Math.ceil(t.getTime() / 1000),
        retries: 3,
      });
      n++;
    }
    await ensureSweeper(client);
    return { scheduled: n, mode: "qstash" };
  } catch (e) {
    console.error("QStash scheduling failed", e);
    return { scheduled: 0, mode: "lazy-only (qstash error)" };
  }
}

let sweeperEnsured = false;
async function ensureSweeper(client: import("@upstash/qstash").Client) {
  if (sweeperEnsured) return;
  await client.schedules.create({
    scheduleId: "basilbrass-sweeper",
    destination: tickUrl(),
    cron: "*/5 * * * *",
    retries: 1,
  });
  sweeperEnsured = true;
}

export async function verifyQstash(req: Request, body: string): Promise<boolean> {
  const sig = req.headers.get("upstash-signature");
  if (!sig || !config.qstashCurrentSigningKey()) return false;
  try {
    const { Receiver } = await import("@upstash/qstash");
    const r = new Receiver({
      currentSigningKey: config.qstashCurrentSigningKey(),
      nextSigningKey: config.qstashNextSigningKey() || config.qstashCurrentSigningKey(),
    });
    const u = new URL(req.url);
    const url = `${config.appUrl()}${u.pathname}${u.search}`;
    return await r.verify({ signature: sig, body, url });
  } catch {
    return false;
  }
}
