import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { siteConfig } from "@/config/site";

import { NavLinks } from "./nav-links";

/** The sidebar's content, shared by the desktop sidebar and the mobile sheet. `alertCount` null = not known yet. */
export function SidebarBody({ onNavigate, alertCount = null }: { onNavigate?: () => void; alertCount?: number | null }) {
  return (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <Link
        href="/dashboard"
        onClick={onNavigate}
        className="rounded-lg px-2 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <Logo tone="light" />
      </Link>
      <NavLinks onNavigate={onNavigate} alertCount={alertCount} />
      <p className="px-3 text-[0.6875rem] leading-relaxed text-sidebar-muted">{siteConfig.tagline}</p>
    </div>
  );
}
