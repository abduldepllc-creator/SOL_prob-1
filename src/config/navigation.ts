import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  Calculator,
  Gauge,
  Landmark,
  LayoutDashboard,
  PlugZap,
  ReceiptText,
  SearchCheck,
  Settings,
  TrendingUp,
  WalletCards,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** False for destinations planned for a future phase. */
  available: boolean;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, available: true, description: "Your electricity at a glance." },
      { href: "/connections", label: "Connections", icon: PlugZap, available: true, description: "Manage your electricity connections." },
    ],
  },
  {
    title: "Track",
    items: [
      { href: "/readings", label: "Meter readings", icon: Gauge, available: true, description: "Record meter readings and build your personal consumption timeline." },
      { href: "/bills", label: "Bills", icon: ReceiptText, available: true, description: "Upload or enter your bills and keep a verified bill history." },
    ],
  },
  {
    title: "Plan",
    items: [
      { href: "/forecast", label: "Forecast", icon: TrendingUp, available: true, description: "Expected units for the current cycle (low, likely, high) and estimated charges before taxes for each." },
      { href: "/budget", label: "Unit budget", icon: WalletCards, available: true, description: "A units budget per billing cycle, with the daily units to stay within it." },
      { href: "/simulator", label: "Energy simulator", icon: Calculator, available: true, description: "Change how you use an appliance and see the estimated units and charges." },
    ],
  },
  {
    title: "Understand",
    items: [
      { href: "/investigator", label: "Bill investigator", icon: SearchCheck, available: true, description: "Understand what changed between your bills." },
      { href: "/alerts", label: "Alerts", icon: BellRing, available: true, description: "Bill and meter reading reminders, and notes when use, a limit, your budget or the forecast needs a look." },
      { href: "/tariffs", label: "Tariffs", icon: Landmark, available: true, description: "Approved residential rates used for estimates, with their official sources." },
    ],
  },
];

export const SETTINGS_NAV_ITEM: NavItem = {
  href: "/settings",
  label: "Settings",
  icon: Settings,
  available: true,
  description: "Manage your profile.",
};

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_SECTIONS.flatMap((s) => s.items), SETTINGS_NAV_ITEM];

export function findNavItem(href: string): NavItem {
  const item = ALL_NAV_ITEMS.find((i) => i.href === href);
  if (!item) throw new Error(`Unknown navigation item: ${href}`);
  return item;
}
