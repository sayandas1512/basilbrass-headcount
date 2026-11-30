"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Route-level motion. Pages opt in with data attributes, so server components stay server components:
 *   data-split          headline: words rise out of a mask
 *   data-reveal         fade/rise in (children of data-stagger animate one after another)
 *   data-stagger        container whose direct children reveal in sequence
 *   data-magnetic       element gently follows the pointer
 * Runs once per route; the board's 15s background refresh does not replay it.
 * Content is never hidden without JS: the `motion` class on <html> is added by an inline
 * script and removed by a failsafe if this component never mounts.
 */
export function RouteMotion() {
  const path = usePathname();

  useGSAP(
    () => {
      (window as unknown as { __motionReady?: boolean }).__motionReady = true;
      const html = document.documentElement;
      if (reduced()) {
        html.classList.remove("motion");
        return;
      }
      const mm = gsap.context(() => {
        gsap.fromTo("header[data-site]", { y: -24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: "expo.out" });

        document.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
          const split = SplitText.create(el, { type: "lines,words", mask: "lines", linesClass: "split-line" });
          gsap.fromTo(split.words, { yPercent: 110, rotate: 4 }, { yPercent: 0, rotate: 0, duration: 1.1, ease: "expo.out", stagger: 0.045, delay: 0.15 });
          gsap.set(el, { autoAlpha: 1 });
        });

        document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el, i) => {
          const below = el.getBoundingClientRect().top > window.innerHeight * 0.95;
          gsap.fromTo(
            el,
            { y: 28, autoAlpha: 0, filter: "blur(6px)" },
            {
              y: 0,
              autoAlpha: 1,
              filter: "blur(0px)",
              duration: 0.9,
              ease: "power3.out",
              delay: below ? 0 : 0.25 + Math.min(i, 6) * 0.08,
              scrollTrigger: below ? { trigger: el, start: "top 92%", once: true } : undefined,
              clearProps: "filter",
            },
          );
        });

        document.querySelectorAll<HTMLElement>("[data-stagger]").forEach((el) => {
          gsap.set(el, { autoAlpha: 1 });
          gsap.fromTo(
            el.children,
            { y: 22, autoAlpha: 0 },
            { y: 0, autoAlpha: 1, duration: 0.7, ease: "power3.out", stagger: 0.07, delay: 0.35, scrollTrigger: { trigger: el, start: "top 95%", once: true } },
          );
        });
      });

      // Magnetic buttons
      const offs: (() => void)[] = [];
      document.querySelectorAll<HTMLElement>("[data-magnetic]").forEach((el) => {
        const xTo = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3.out" });
        const yTo = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3.out" });
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          xTo((e.clientX - (r.left + r.width / 2)) * 0.25);
          yTo((e.clientY - (r.top + r.height / 2)) * 0.35);
        };
        const leave = () => {
          xTo(0);
          yTo(0);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", leave);
        offs.push(() => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerleave", leave);
        });
      });

      return () => {
        offs.forEach((f) => f());
        mm.revert();
      };
    },
    { dependencies: [path], revertOnUpdate: true },
  );

  return null;
}

/** Number that tweens from its previous value whenever it changes (live board refreshes). */
export function CountUp({ value, prefix = "", locale = false, className }: { value: number; prefix?: string; locale?: boolean; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const fmt = (n: number) => prefix + (locale ? Math.round(n).toLocaleString("en-IN") : String(Math.round(n)));

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const from = shown.current ?? 0;
    shown.current = value;
    if (reduced() || from === value) {
      node.textContent = fmt(value);
      return;
    }
    const o = { n: from };
    const tw = gsap.to(o, { n: value, duration: from === 0 ? 1.4 : 0.9, ease: "power3.out", delay: from === 0 ? 0.4 : 0, onUpdate: () => (node.textContent = fmt(o.n)) });
    if (from !== 0) gsap.fromTo(node, { color: "#a8813b" }, { color: "inherit", duration: 1.6, ease: "power2.out" });
    return () => {
      tw.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span ref={el} className={className}>
      {fmt(value)}
    </span>
  );
}

/** Capacity bar that grows to its value and eases to new values on refresh. */
export function Bar({ pct, className }: { pct: number; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!el.current) return;
    if (reduced()) {
      el.current.style.width = `${pct}%`;
      return;
    }
    gsap.fromTo(el.current, { width: first.current ? "0%" : el.current.style.width }, { width: `${pct}%`, duration: first.current ? 1.6 : 0.9, ease: "expo.out", delay: first.current ? 0.5 : 0 });
    first.current = false;
  }, [pct]);
  return <div ref={el} className={className} style={{ width: `${pct}%` }} />;
}
