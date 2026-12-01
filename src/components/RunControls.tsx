"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function AutoRefresh({ seconds = 15, active }: { seconds?: number; active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds, active]);
  return null;
}

export function Countdown({ to, status }: { to: string; status: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (status !== "active") return null;
  if (now === null) return <span className="tabular">…</span>;
  const ms = new Date(to).getTime() - now;
  if (ms <= 0) return <span className="tabular">closing…</span>;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return <span className="tabular">{m}m {String(s).padStart(2, "0")}s left</span>;
}

async function post(url: string, body?: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return res.json().catch(() => ({}));
}

export function RunActions({ runId, status }: { runId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  if (status !== "active") return null;
  return (
    <div className="flex flex-wrap gap-2">
      <button
        className="rounded-lg bg-oxblood px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
        disabled={busy !== null}
        onClick={async () => {
          if (!confirm("Close RSVPs now and send the final headcount to the host?")) return;
          setBusy("close");
          await post(`/api/runs/${runId}/close`);
          setBusy(null);
          router.refresh();
        }}
      >
        {busy === "close" ? "Closing…" : "Close RSVPs now"}
      </button>
      <button
        className="rounded-lg border border-alert/40 px-3 py-2 text-sm font-medium text-alert disabled:opacity-50"
        disabled={busy !== null}
        onClick={async () => {
          if (!confirm("Stop this run? No more emails will go to guests and no final headcount will be sent.")) return;
          setBusy("stop");
          await post(`/api/runs/${runId}/stop`);
          setBusy(null);
          router.refresh();
        }}
      >
        {busy === "stop" ? "Stopping…" : "Stop all emails"}
      </button>
    </div>
  );
}

export function SimulateReply({ runId, guestIds, disabled }: { runId: string; guestIds: string[]; disabled: boolean }) {
  const router = useRouter();
  const [guest, setGuest] = useState(guestIds[0] ?? "");
  const [text, setText] = useState("");
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        setBusy(true);
        const r = await post(`/api/runs/${runId}/reply`, { guest_id: guest, text });
        setBusy(false);
        setOut(r.ok ? `${r.outcome.replace(/_/g, " ")} · ${r.interpretation?.summary ?? ""}` : r.error);
        setText("");
        router.refresh();
      }}
    >
      <div className="flex gap-2">
        <select value={guest} onChange={(e) => setGuest(e.target.value)} className="rounded-md border border-line bg-paper px-2 py-1.5 font-mono text-sm" disabled={disabled}>
          {guestIds.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='e.g. "yes, will bring my wife, she is Jain"'
          className="min-w-0 flex-1 rounded-md border border-line bg-paper px-2 py-1.5 text-sm"
          disabled={disabled}
        />
      </div>
      <button disabled={busy || disabled} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-brass disabled:opacity-50">
        {busy ? "Reading reply…" : "Feed reply"}
      </button>
      {out && <p className="text-xs text-muted">{out}</p>}
    </form>
  );
}

export function PlateCost({ runId, value }: { runId: string; value: number }) {
  const router = useRouter();
  const [v, setV] = useState(String(value));
  return (
    <form
      className="flex items-center gap-2 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        await post(`/api/runs/${runId}/settings`, { plate_cost: Number(v) });
        router.refresh();
      }}
    >
      <span className="text-muted">Cost per plate ₹</span>
      <input value={v} onChange={(e) => setV(e.target.value)} inputMode="numeric" className="w-24 rounded-md border border-line bg-paper px-2 py-1 tabular" />
      <button className="rounded-md border border-line px-2 py-1 hover:border-brass">Save</button>
    </form>
  );
}
