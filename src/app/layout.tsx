import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { config } from "@/lib/config";

export const metadata: Metadata = {
  title: "Basil & Brass - Headcount",
  description: "Upload a guest list, get a reliable headcount and dietary summary back. No chasing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <header className="border-b border-line bg-card/80 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
            <Link href="/" className="flex items-baseline gap-2">
              <span className="font-serif text-xl font-semibold text-basil">Basil &amp; Brass</span>
              <span className="eyebrow">Headcount</span>
            </Link>
            <nav className="flex gap-5 text-sm text-muted">
              <Link href="/" className="hover:text-ink">Upload</Link>
              <Link href="/runs" className="hover:text-ink">All events</Link>
              <Link href="/accuracy" className="hover:text-ink">Reply accuracy</Link>
              <Link href="/docs" className="hover:text-ink">API</Link>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line py-4 text-center text-xs text-muted">
          Basil &amp; Brass Events, Pune · build <span className="font-mono">{config.commitSha()}</span> · guests and host only, never the caterer
        </footer>
      </body>
    </html>
  );
}
