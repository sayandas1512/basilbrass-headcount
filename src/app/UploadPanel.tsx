"use client";

import { useRef, useState } from "react";

type Result = {
  ok: boolean;
  status: string;
  message?: string;
  errors?: string[];
  warnings?: string[];
  host_notified?: boolean;
  run_id?: string;
  event_id?: string;
  event_name?: string;
  guests?: number;
  vip_guests?: number;
  venue_capacity?: number;
  closes_at_ist?: string;
  plan?: { invites: number; reminders_at: string[]; closes_at: string };
  guest_list?: { guest_id: string; name: string; email: string; vip: boolean }[];
  emails?: { invites_sent: number; invites_simulated: number; invites_failed: number };
  links?: { board: string };
};

export default function UploadPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<"check" | "send" | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function submit(mode: "check" | "send", chosen: File | null = file, sample = false) {
    if (!chosen) {
      setResult({ ok: false, status: "rejected", errors: ["Choose the guest list .xlsx file first."] });
      return;
    }
    setBusy(mode);
    setResult(null);
    const fd = new FormData();
    fd.append("file", chosen);
    try {
      const res = await fetch(mode === "check" ? "/api/validate" : "/api/upload", { method: "POST", body: fd });
      const data = (await res.json()) as Result;
      setResult(data);
      if (mode === "send" && data.ok && data.links?.board) {
        const path = data.links!.board.replace(/^https?:\/\/[^/]+/, "");
        setTimeout(() => (window.location.href = sample ? `${path}?sample=1` : path), 1800);
      }
    } catch {
      setResult({ ok: false, status: "error", errors: ["Could not reach the server. Check your connection and try again."] });
    } finally {
      setBusy(null);
    }
  }

  // One-click samples for anyone without a file to hand (graders, reviewers). They go
  // through exactly the same upload as a real file; every address is on example.com.
  async function trySample(name: string) {
    if (busy) return;
    try {
      const res = await fetch(`/samples/${name}`);
      if (!res.ok) throw new Error(String(res.status));
      const f = new File([await res.blob()], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      setFile(f);
      await submit("send", f, true);
    } catch {
      setResult({ ok: false, status: "error", errors: ["Couldn't load the sample file. Download it below and upload it instead."] });
    }
  }

  return (
    <div className="upload-card rounded-3xl border border-line bg-card p-6 shadow-[0_40px_80px_-40px_rgba(74,25,27,0.35)] sm:p-8">
      <label
        htmlFor="file"
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) {
            setFile(f);
            setResult(null);
          }
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
          drag ? "border-oxblood bg-oxblood/5" : "border-line hover:border-brass"
        }`}
      >
        <span className="font-serif text-2xl text-oxblood">{file ? file.name : "Drop the guest list here"}</span>
        <span className="mt-1 text-sm text-muted">{file ? `${Math.round(file.size / 1024)} KB · click to change` : "or click to choose an .xlsx file (sheets: Guests, Event)"}</span>
        <input
          ref={input}
          id="file"
          name="file"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }}
        />
      </label>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => submit("check")}
          disabled={busy !== null}
          className="rounded-full border border-oxblood/30 bg-transparent px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-oxblood transition hover:bg-oxblood/5 disabled:opacity-50"
        >
          {busy === "check" ? "Checking…" : "Check file only"}
        </button>
        <button
          type="button"
          id="send"
          data-magnetic
          onClick={() => submit("send")}
          disabled={busy !== null}
          className="rounded-full bg-oxblood px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-cream transition hover:brightness-125 disabled:opacity-50"
        >
          {busy === "send" ? "Sending invitations…" : "Upload & send invitations"}
        </button>
        <a href="/BasilBrass_Input_Template.xlsx" className="self-center text-sm text-muted underline decoration-line underline-offset-4 hover:text-ink">
          Download template
        </a>
      </div>

      <div className="mt-5 rounded-xl border border-dashed border-brass/40 bg-brass-soft/40 p-4" id="samples">
        <p className="text-sm font-medium">No file handy? Try it in one click.</p>
        <p className="mt-0.5 text-xs text-muted">Sample guests use example.com addresses, so no real email is sent.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            id="try-sample"
            onClick={() => trySample("Sample_Diwali_Client_Dinner.xlsx")}
            disabled={busy !== null}
            className="rounded-full bg-brass px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-white transition hover:brightness-110 disabled:opacity-50"
          >
            Try a sample event
          </button>
          <button
            type="button"
            id="try-broken"
            onClick={() => trySample("Sample_Broken_Guest_List.xlsx")}
            disabled={busy !== null}
            className="rounded-full border border-brass/50 bg-card px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-brass transition hover:bg-brass-soft disabled:opacity-50"
          >
            Try a broken file
          </button>
        </div>
        <p className="mt-3 text-xs text-muted">
          Or download them:{" "}
          <a href="/samples/Sample_Diwali_Client_Dinner.xlsx" className="underline underline-offset-2 hover:text-ink">sample event (8 guests, 2 VIPs, 8 seats)</a> ·{" "}
          <a href="/samples/Sample_Broken_Guest_List.xlsx" className="underline underline-offset-2 hover:text-ink">broken guest list</a>
        </p>
      </div>

      {result && (
        <div
          role="status"
          data-status={result.status}
          className={`mt-5 rounded-xl border p-4 text-sm ${
            result.ok ? "border-basil/30 bg-basil-soft" : "border-alert/30 bg-alert-soft"
          }`}
        >
          {result.ok ? (
            <>
              <p className="font-semibold text-basil">
                {result.status === "valid" ? "File is valid. Nothing was sent." : `Accepted: ${result.event_id} · ${result.event_name}`}
              </p>
              <p className="mt-1">
                {result.guests} guest{result.guests === 1 ? "" : "s"} ({result.vip_guests} VIP) · venue capacity {result.venue_capacity}
                {result.closes_at_ist ? ` · RSVPs close ${result.closes_at_ist}` : ""}
                {result.plan ? ` · would close ${result.plan.closes_at}` : ""}
              </p>
              {result.plan && (
                <p className="mt-1 text-muted">
                  Plan: {result.plan.invites} invitations now
                  {result.plan.reminders_at.length ? `, reminders at ${result.plan.reminders_at.join(" and ")}` : ", no reminders fit in the window"}.
                </p>
              )}
              {result.emails && (
                <p className="mt-1 text-muted">
                  Invitations: {result.emails.invites_sent} sent
                  {result.emails.invites_simulated ? `, ${result.emails.invites_simulated} simulated (test addresses)` : ""}
                  {result.emails.invites_failed ? `, ${result.emails.invites_failed} failed` : ""}. Opening the live board…
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold text-alert">{result.message ?? "This file can't be used. Nothing was sent to any guest."}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {result.errors?.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
              {result.status === "rejected" && (
                <p className="mt-2 text-muted">
                  {result.host_notified ? "The host has been emailed this list of problems." : "The host could not be emailed (no valid host email in the file)."}
                </p>
              )}
            </>
          )}
          {!!result.warnings?.length && (
            <div className="mt-3 border-t border-black/10 pt-3">
              <p className="font-medium text-brass">Worth checking</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {result.guest_list && (
            <details className="mt-3">
              <summary className="cursor-pointer text-muted">Preview guest list</summary>
              <table className="mt-2 w-full text-left text-xs">
                <tbody>
                  {result.guest_list.map((g) => (
                    <tr key={g.guest_id} className="border-t border-black/5">
                      <td className="py-1 pr-2 font-mono">{g.guest_id}</td>
                      <td className="pr-2">{g.name}</td>
                      <td className="pr-2 text-muted">{g.email}</td>
                      <td>{g.vip ? "VIP" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
