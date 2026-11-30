import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { config } from "@/lib/config";
import Assistant from "@/components/Assistant";
import { RouteMotion } from "@/components/Motion";

export const metadata: Metadata = {
  title: "Basil & Brass - Headcount",
  description: "Upload a guest list, get a reliable headcount and dietary summary back. No chasing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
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
        <header data-site className="sticky top-0 z-40 border-b border-line bg-card/70 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
            <Link href="/" className="flex shrink-0 items-baseline gap-2 whitespace-nowrap">
              <span className="font-serif text-xl font-semibold text-basil">Basil &amp; Brass</span>
              <span className="eyebrow hidden sm:inline">Headcount</span>
            </Link>
            <nav className="flex gap-3 overflow-x-auto whitespace-nowrap text-xs text-muted sm:gap-5 sm:text-sm">
              <Link href="/" className="nav-link">Upload</Link>
              <Link href="/runs" className="nav-link">All events</Link>
              <Link href="/accuracy" className="nav-link">Reply accuracy</Link>
              <Link href="/docs" className="nav-link">API</Link>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line py-4 text-center text-xs text-muted">
          Basil &amp; Brass Events, Pune · build <span className="font-mono">{config.commitSha()}</span> · guests and host only, never the caterer
        </footer>
        <Assistant />
      </body>
    </html>
  );
}
