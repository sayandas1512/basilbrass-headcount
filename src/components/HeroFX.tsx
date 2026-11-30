"use client";

import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Soft basil/brass light drifting behind the hero. Purely decorative. */
export function Orbs() {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (reduced()) return;
      gsap.utils.toArray<HTMLElement>(".bb-orb").forEach((o, i) => {
        gsap.fromTo(o, { scale: 0.6, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 2.2, delay: 0.2 * i, ease: "expo.out" });
        gsap.to(o, {
          x: () => gsap.utils.random(-90, 90),
          y: () => gsap.utils.random(-60, 60),
          duration: () => gsap.utils.random(9, 14),
          repeat: -1,
          yoyo: true,
          repeatRefresh: true,
          ease: "sine.inOut",
        });
      });
      const move = (e: PointerEvent) => {
        gsap.to(".bb-orb-follow", { x: (e.clientX / window.innerWidth - 0.5) * 80, y: (e.clientY / window.innerHeight - 0.5) * 60, duration: 1.6, ease: "power3.out" });
      };
      window.addEventListener("pointermove", move);
      return () => window.removeEventListener("pointermove", move);
    },
    { scope: root },
  );
  return (
    <div ref={root} aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="bb-orb-follow absolute inset-0">
        <div className="bb-orb absolute -left-24 top-10 h-[420px] w-[420px] rounded-full bg-basil/20 blur-[90px]" />
        <div className="bb-orb absolute right-[-120px] top-[-60px] h-[380px] w-[380px] rounded-full bg-brass/25 blur-[90px]" />
        <div className="bb-orb absolute bottom-[-160px] left-1/3 h-[360px] w-[360px] rounded-full bg-sky/10 blur-[100px]" />
      </div>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(31,36,32,0.07)_1px,transparent_0)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
    </div>
  );
}

const REPLIES: [string, string, string][] = [
  ["Yes! Will bring my wife, she's Jain", "ATTENDING · 2 · Jain", "basil"],
  ["maybe, let me check", "1 clarifying email", "brass"],
  ["haan, aa raha hoon", "ATTENDING · 1", "basil"],
  ["Sorry, can't make it", "DECLINED", "muted"],
  ["me + 2 kids, one is vegan", "ATTENDING · 3 · Vegan", "basil"],
  ["please stop emailing me", "opted out · never emailed", "muted"],
  ["Coming with my team of 6", "WAITLISTED if full", "brass"],
  ["(VIP, no reply)", "ESCALATION to host", "alert"],
];

const TONE: Record<string, string> = {
  basil: "bg-basil-soft text-basil",
  brass: "bg-brass-soft text-brass",
  muted: "bg-black/5 text-muted",
  alert: "bg-alert-soft text-alert",
};

/** Infinite strip of real-sounding replies and how the app reads each one. */
export function ReplyMarquee() {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const track = root.current?.querySelector<HTMLElement>(".bb-track");
      if (!track || reduced()) return;
      const tween = gsap.to(track, { xPercent: -50, duration: 38, ease: "none", repeat: -1 });
      const slow = () => gsap.to(tween, { timeScale: 0.2, duration: 0.6 });
      const fast = () => gsap.to(tween, { timeScale: 1, duration: 0.6 });
      root.current!.addEventListener("pointerenter", slow);
      root.current!.addEventListener("pointerleave", fast);
      gsap.fromTo(root.current, { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 1, delay: 0.9, ease: "power3.out" });
    },
    { scope: root },
  );
  const items = [...REPLIES, ...REPLIES];
  return (
    <div ref={root} className="relative mt-12 overflow-hidden py-2 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]" aria-label="Examples of guest replies and how they are read">
      <div className="bb-track flex w-max gap-3">
        {items.map(([q, a, tone], i) => (
          <div key={i} className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-card/80 py-1.5 pl-4 pr-1.5 text-sm shadow-sm backdrop-blur" aria-hidden={i >= REPLIES.length}>
            <span className="font-serif italic text-ink/80">&ldquo;{q}&rdquo;</span>
            <span className="text-muted">→</span>
            <span className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${TONE[tone]}`}>{a}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
