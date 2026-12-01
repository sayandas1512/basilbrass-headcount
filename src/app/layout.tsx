import type { Metadata } from "next";
import Link from "next/link";
import { Cormorant, Hanken_Grotesk } from "next/font/google";
import "./globals.css";
import { config } from "@/lib/config";
import Assistant from "@/components/Assistant";
import { RouteMotion } from "@/components/Motion";

// Display: a high-contrast serif set in capitals. Body: a quiet grotesk. Both self-hosted at build time.
const display = Cormorant({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--font-display", display: "swap" });
const body = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-body", display: "swap" });

export const metadata: Metadata = {
  title: "Basil & Brass - Headcount",
  description: "Upload a guest list, get a reliable headcount and dietary summary back. No chasing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`h-full antialiased ${display.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        {/* Hide animated elements only when JS will animate them; a failsafe shows everything if it never does. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "if(!matchMedia('(prefers-reduced-motion: reduce)').matches){document.documentElement.classList.add('motion');setTimeout(function(){if(!window.__motionReady)document.documentElement.classList.remove('motion')},2500)}",
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <RouteMotion />
        <header data-site className="sticky top-0 z-40 border-b border-line/70 bg-paper/80 backdrop-blur-md">
          <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-3.5">
            <div className="min-w-0">
            <nav className="hidden gap-3 overflow-x-auto sm:flex whitespace-nowrap text-[11px] uppercase tracking-[0.18em] text-muted sm:gap-6">
              <Link href="/" className="nav-link">Upload</Link>
              <Link href="/runs" className="nav-link">Events</Link>
              <Link href="/accuracy" className="nav-link hidden md:inline">Accuracy</Link>
              <Link href="/docs" className="nav-link hidden md:inline">API</Link>
            </nav>
            </div>
            <Link href="/" className="flex flex-col items-center whitespace-nowrap leading-none text-oxblood">
              <span className="font-serif text-xl uppercase tracking-[0.14em] sm:text-2xl">Basil &amp; Brass</span>
              <span className="mt-1 text-[9px] uppercase tracking-[0.42em] text-brass">Headcount</span>
            </Link>
            <div className="flex justify-end">
              <Link href="/#samples" className="hidden rounded-full border border-oxblood/30 px-4 py-2 text-[11px] uppercase tracking-[0.18em] text-oxblood transition hover:bg-oxblood hover:text-cream sm:inline-block">
                Try a sample
              </Link>
            </div>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="overflow-hidden bg-paper text-oxblood">
          <div className="mx-auto grid max-w-7xl gap-8 border-t border-line px-5 pt-12 pb-6 text-sm sm:grid-cols-3">
            <div>
              <p className="max-w-xs text-muted">Basil &amp; Brass Events, Pune. One verified headcount for every event, sent straight to the host.</p>
            </div>
            <ul className="space-y-1.5 text-muted">
              <li><Link href="/" className="nav-link">Upload a guest list</Link></li>
              <li><Link href="/runs" className="nav-link">All events</Link></li>
              <li><Link href="/accuracy" className="nav-link">Reply accuracy</Link></li>
              <li><Link href="/docs" className="nav-link">API</Link></li>
            </ul>
            <p className="text-xs text-muted sm:text-right">
              Guests and host only, never the caterer.
              <br />
              build <span className="font-mono">{config.commitSha()}</span>
            </p>
          </div>
          <p aria-hidden className="select-none whitespace-nowrap px-3 text-center font-serif uppercase leading-[0.78] tracking-[-0.01em] text-oxblood" style={{ fontSize: "clamp(3rem, 14.2vw, 15rem)" }}>
            Basil &amp; Brass
          </p>
        </footer>
        <Assistant />
      </body>
    </html>
  );
}
