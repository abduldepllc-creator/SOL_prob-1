import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** Headline metric tile. `badge` is where illustrative figures get labelled. */
export function StatCard({
  icon: Icon,
  label,
  value,
  detail,
  badge,
  footer,
  illustrative = false,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  badge?: React.ReactNode;
  footer?: React.ReactNode;
  illustrative?: boolean;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-card",
        illustrative && "demo-hatch border-dashed border-demo/30",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-secondary text-primary">
            <Icon className="size-[18px]" aria-hidden="true" />
          </span>
          <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
        </div>
        {badge}
      </div>
      <div className="space-y-1">
        <div className="numeric text-[1.75rem] leading-none font-bold tracking-tight text-ink">{value}</div>
        {detail ? <p className="text-[0.8125rem] text-muted-foreground">{detail}</p> : null}
      </div>
      {footer ? <div className="mt-auto">{footer}</div> : null}
    </section>
  );
}
