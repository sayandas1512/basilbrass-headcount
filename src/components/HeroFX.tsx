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

const DARK_TONE: Record<string, string> = {
  basil: "bg-basil-soft text-basil",
  brass: "bg-brass-soft text-brass",
  muted: "bg-cream/85 text-ink",
  alert: "bg-alert-soft text-alert",
};

/** Infinite strip of real-sounding replies and how the app reads each one. */
export function ReplyMarquee({ dark = false }: { dark?: boolean }) {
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
          <div key={i} className={`flex shrink-0 items-center gap-2 rounded-full border py-1.5 pl-4 pr-1.5 text-sm backdrop-blur ${dark ? "border-cream/15 bg-cream/[0.06]" : "border-line bg-card/80 shadow-sm"}`} aria-hidden={i >= REPLIES.length}>
            <span className={`font-serif text-base italic ${dark ? "text-cream/85" : "text-ink/80"}`}>&ldquo;{q}&rdquo;</span>
            <span className={dark ? "text-cream/40" : "text-muted"}>→</span>
            <span className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${dark ? DARK_TONE[tone] : TONE[tone]}`}>{a}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- maison hero
const FLOAT: { q: string; a: string; pos: string; rot: number; depth: number }[] = [
  { q: "Yes! Bringing my wife, she's Jain", a: "ATTENDING · 2 · Jain", pos: "left-[4%] top-[14%]", rot: -4, depth: 1.2 },
  { q: "maybe, let me check", a: "1 clarifying email", pos: "right-[5%] top-[10%]", rot: 3, depth: 0.8 },
  { q: "haan, aa raha hoon", a: "ATTENDING · 1", pos: "left-[9%] bottom-[16%]", rot: 2, depth: 0.9 },
  { q: "(VIP, no reply)", a: "ESCALATION to host", pos: "right-[8%] bottom-[18%]", rot: -3, depth: 1.3 },
  { q: "Coming with my team of 6", a: "WAITLISTED if full", pos: "right-[30%] top-[4%] hidden xl:block", rot: -2, depth: 0.6 },
  { q: "please stop emailing me", a: "never emailed again", pos: "left-[19%] bottom-[3%] hidden xl:block", rot: 2, depth: 0.7 },
];

/** Reply cards floating around the hero headline, drifting gently and following the pointer in depth. */
export function FloatingReplies() {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const cards = gsap.utils.toArray<HTMLElement>(".bb-float");
      if (reduced()) return;
      gsap.fromTo(cards, { autoAlpha: 0, y: 40, scale: 0.92 }, { autoAlpha: 1, y: 0, scale: 1, duration: 1.4, stagger: 0.12, delay: 0.5, ease: "expo.out" });
      cards.forEach((c, i) =>
        gsap.to(c.querySelector(".bb-bob"), { y: i % 2 ? 12 : -12, duration: 3.2 + i * 0.4, repeat: -1, yoyo: true, ease: "sine.inOut" }),
      );
      const move = (e: PointerEvent) => {
        const x = e.clientX / window.innerWidth - 0.5;
        const y = e.clientY / window.innerHeight - 0.5;
        cards.forEach((c) => gsap.to(c, { x: x * 40 * Number(c.dataset.depth), y: y * 30 * Number(c.dataset.depth), duration: 1.4, ease: "power3.out" }));
      };
      window.addEventListener("pointermove", move);
      return () => window.removeEventListener("pointermove", move);
    },
    { scope: root },
  );
  return (
    <div ref={root} aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
      {FLOAT.map((f, i) => (
        <div key={i} className={`bb-float absolute ${f.pos}`} data-depth={f.depth}>
          <div className="bb-bob" style={{ transform: `rotate(${f.rot}deg)` }}>
            <div className="w-[230px] rounded-2xl border border-cream/15 bg-cream/[0.07] p-4 text-cream shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)] backdrop-blur-md">
              <p className="font-serif text-lg italic leading-snug">&ldquo;{f.q}&rdquo;</p>
              <p className="mt-3 inline-block rounded-full bg-cream/90 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wide text-oxblood">→ {f.a}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
