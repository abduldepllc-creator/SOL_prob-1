import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { siteConfig } from "@/config/site";

import { NavLinks } from "./nav-links";

export function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <Link
        href="/dashboard"
        onClick={onNavigate}
        className="rounded-lg px-2 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <Logo tone="light" />
      </Link>
      <NavLinks onNavigate={onNavigate} />
      <p className="px-3 text-[0.6875rem] leading-relaxed text-sidebar-muted">{siteConfig.tagline}</p>
    </div>
  );
}

/** Fixed sidebar on large screens. Mobile uses MobileNav (a slide-over sheet). */
export function AppSidebar() {
  return (
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-sidebar-border bg-sidebar lg:block">
      <SidebarBody />
    </aside>
  );
}
