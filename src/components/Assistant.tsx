"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

type Msg = { role: "user" | "assistant"; text: string };

const GENERAL = ["How does the headcount work?", "What happens with a \"maybe\" reply?", "What if a VIP doesn't reply?", "What should the Excel file contain?"];
const ON_BOARD = ["How many people are coming?", "Who hasn't replied yet?", "What are the dietary needs?", "Is anyone waitlisted?"];

function inline(s: string, k: string): React.ReactNode[] {
  return s.split(/(\*\*.+?\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((part, i) => {
    const key = `${k}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={key}>{inline(part.slice(2, -2), key)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return (
        <code key={key} className="rounded bg-black/5 px-1 font-mono text-[12px]">
          {part.slice(1, -1)}
        </code>
      );
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={key} className="text-muted">{inline(part.slice(1, -1), key)}</em>;
    return <span key={key}>{part}</span>;
  });
}

// Minimal, safe formatting: **bold**, *italic*, `code`, bullet lines. No HTML injection.
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-2" />;
        const bullet = /^([-*•]|\d+\.)\s+/.exec(t);
        return bullet ? (
          <div key={i} className="flex gap-2 pl-1">
            <span className="text-brass">{/\d/.test(bullet[1]) ? bullet[1] : "•"}</span>
            <span>{inline(t.slice(bullet[0].length), String(i))}</span>
          </div>
        ) : (
          <p key={i}>{inline(t, String(i))}</p>
        );
      })}
    </>
  );
}

export default function Assistant() {
  const path = usePathname();
  const runId = /^\/runs\/([a-z0-9]+)/i.exec(path ?? "")?.[1];
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const reduce = useRef(false);

  useGSAP(
    () => {
      reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      gsap.set(panel.current, { autoAlpha: 0, scale: 0.6, y: 24, transformOrigin: "100% 100%" });
      if (reduce.current) return;
      gsap.fromTo(".bb-fab", { scale: 0, rotate: -90 }, { scale: 1, rotate: 0, duration: 0.9, delay: 1.2, ease: "back.out(2)" });
      const fab = root.current?.querySelector<HTMLElement>(".bb-fab");
      const grow = () => gsap.to(fab!, { scale: 1.08, duration: 0.3, ease: "power2.out" });
      const shrink = () => gsap.to(fab!, { scale: 1, duration: 0.3, ease: "power2.out" });
      fab?.addEventListener("pointerenter", grow);
      fab?.addEventListener("pointerleave", shrink);
      return () => {
        fab?.removeEventListener("pointerenter", grow);
        fab?.removeEventListener("pointerleave", shrink);
      };
      gsap.to(".bb-fab-ring", { scale: 1.9, opacity: 0, duration: 1.8, repeat: -1, ease: "power2.out", delay: 2 });
    },
    { scope: root },
  );

  function toggle() {
    const next = !open;
    setOpen(next);
    const d = reduce.current ? 0 : 1;
    const q = (sel: string) => root.current?.querySelectorAll(sel) ?? [];
    if (next) {
      gsap.to(panel.current, { autoAlpha: 1, scale: 1, y: 0, duration: 0.55 * d, ease: "expo.out" });
      gsap.fromTo(q(".bb-chip"), { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, stagger: 0.06, duration: 0.45 * d, delay: 0.15 * d, ease: "power3.out" });
      gsap.to(q(".bb-fab-icon"), { rotate: 135, duration: 0.4 * d, ease: "power3.inOut" });
      setTimeout(() => field.current?.focus(), 300);
    } else {
      gsap.to(panel.current, { autoAlpha: 0, scale: 0.6, y: 24, duration: 0.35 * d, ease: "power3.in" });
      gsap.to(q(".bb-fab-icon"), { rotate: 0, duration: 0.4 * d, ease: "power3.inOut" });
    }
  }

  // Animate each new bubble in and keep the newest in view.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const last = el.querySelector(".bb-msg:last-of-type");
    if (last && !reduce.current) gsap.fromTo(last, { y: 16, autoAlpha: 0, scale: 0.97 }, { y: 0, autoAlpha: 1, scale: 1, duration: 0.45, ease: "power3.out" });
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text }];
    setMsgs(next);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next, run_id: runId }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      setMsgs([...next, { role: "assistant", text: data.answer ?? data.error ?? "Sorry, something went wrong." }]);
    } catch {
      setMsgs([...next, { role: "assistant", text: "I couldn't reach the server. Check your connection and try again." }]);
    } finally {
      setBusy(false);
    }
  }

  const chips = runId ? ON_BOARD : GENERAL;

  return (
    <div ref={root} className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3 print:hidden">
      <div
        ref={panel}
        role="dialog"
        aria-label="Headcount assistant"
        aria-hidden={!open}
        className="pointer-events-auto invisible flex h-[min(560px,calc(100vh-120px))] w-[min(380px,calc(100vw-40px))] flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-[0_24px_60px_-12px_rgba(31,36,32,0.35)]"
      >
        <div className="relative overflow-hidden bg-oxblood px-5 py-4 text-white">
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-brass/40 blur-2xl" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-soft">Ask Basil</p>
          <p className="mt-0.5 font-serif text-lg leading-snug">{runId ? "Questions about this event?" : "How can I help with your headcount?"}</p>
        </div>
        <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
          {!msgs.length && (
            <div>
              <p className="text-muted">{runId ? "I can read this event's live board. Try:" : "I know how this app works, end to end. Try:"}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {chips.map((c) => (
                  <button key={c} type="button" onClick={() => ask(c)} className="bb-chip rounded-full border border-line bg-paper px-3 py-1.5 text-left text-[13px] transition-colors hover:border-brass hover:bg-brass-soft">
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`bb-msg flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] space-y-1 rounded-2xl px-3.5 py-2.5 leading-relaxed ${m.role === "user" ? "rounded-br-md bg-oxblood text-white" : "rounded-bl-md bg-paper text-ink"}`}>
                {m.role === "user" ? m.text : <Rich text={m.text} />}
              </div>
            </div>
          ))}
          {busy && (
            <div className="bb-msg flex justify-start" aria-label="Assistant is typing">
              <div className="flex gap-1 rounded-2xl rounded-bl-md bg-paper px-4 py-3">
                {[0, 1, 2].map((d) => (
                  <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brass" style={{ animationDelay: `${d * 0.15}s` }} />
                ))}
              </div>
            </div>
          )}
        </div>
        <form
          className="flex gap-2 border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input
            ref={field}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={1500}
            placeholder="Ask about RSVPs, VIPs, the report…"
            aria-label="Your question"
            className="flex-1 rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none focus:border-brass"
          />
          <button type="submit" disabled={busy || !input.trim()} className="rounded-xl bg-oxblood px-4 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40">
            Send
          </button>
        </form>
      </div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={open ? "Close assistant" : "Open assistant"}
        className="bb-fab pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full bg-oxblood text-white shadow-[0_10px_30px_-6px_rgba(74,25,27,0.55)]"
      >
        <span className="bb-fab-ring pointer-events-none absolute inset-0 rounded-full border-2 border-brass" />
        <svg className="bb-fab-icon h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          {open ? <path d="M12 5v14M5 12h14" /> : <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />}
        </svg>
      </button>
    </div>
  );
}
