import { cn } from "@/lib/utils";

/** BijliWise mark: a spark inside a rounded "meter" tile. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <defs>
        <linearGradient id="bw-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.56 0.11 178)" />
          <stop offset="1" stopColor="oklch(0.4 0.09 190)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#bw-tile)" />
      <path
        d="M17.6 5.5 9.4 17.3a.6.6 0 0 0 .5.95h4.9l-1.6 8.1c-.1.55.6.85.93.4l8.3-11.9a.6.6 0 0 0-.5-.95h-4.9l1.5-8c.1-.55-.6-.85-.93-.4Z"
        fill="oklch(0.86 0.16 85)"
      />
    </svg>
  );
}

export function Logo({
  className,
  tone = "dark",
}: {
  className?: string;
  /** "dark" text for light surfaces, "light" text for the navy sidebar. */
  tone?: "dark" | "light";
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span
        className={cn(
          "font-heading text-lg font-bold tracking-tight",
          tone === "dark" ? "text-ink" : "text-white",
        )}
      >
        Bijli
        <span className={tone === "dark" ? "text-primary" : "text-sidebar-primary"}>Wise</span>
      </span>
    </span>
  );
}
