"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ROUTES = [
  { href: "/", label: "Phrasebook" },
  { href: "/compose", label: "Compose" },
] as const;

export default function SiteNav() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1 font-mono text-[0.6875rem] uppercase tracking-[0.18em]">
      {ROUTES.map((r, i) => {
        const isActive = pathname === r.href;
        return (
          <span key={r.href} className="flex items-center gap-1">
            {i > 0 && <span className="text-ink-whisper/40">·</span>}
            {isActive ? (
              <span className="text-ink">{r.label}</span>
            ) : (
              <Link
                href={r.href}
                className="text-ink-whisper transition hover:text-clay"
              >
                {r.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
