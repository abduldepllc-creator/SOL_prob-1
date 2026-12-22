"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { NAV_SECTIONS, SETTINGS_NAV_ITEM, type NavItem } from "@/config/navigation";
import { cn } from "@/lib/utils";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon
        className={cn(
          "size-[18px] shrink-0",
          active ? "text-sidebar-primary" : "text-sidebar-muted group-hover:text-sidebar-foreground",
        )}
        aria-hidden="true"
      />
      <span className="flex-1 truncate">{item.label}</span>
      {!item.available ? (
        <span className="rounded-full border border-sidebar-border px-1.5 py-px text-[0.625rem] font-semibold tracking-wide text-sidebar-muted uppercase">
          Soon
        </span>
      ) : null}
    </Link>
  );
}

/** Sidebar navigation shared by the desktop sidebar and the mobile sheet. */
export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-6">
      {NAV_SECTIONS.map((section) => (
        <div key={section.title} className="space-y-1">
          <p className="px-3 pb-1 text-[0.6875rem] font-semibold tracking-wider text-sidebar-muted uppercase">
            {section.title}
          </p>
          {section.items.map((item) => (
            <NavLink key={item.href} item={item} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
      <div className="mt-auto space-y-1">
        <NavLink item={SETTINGS_NAV_ITEM} onNavigate={onNavigate} />
      </div>
    </nav>
  );
}
