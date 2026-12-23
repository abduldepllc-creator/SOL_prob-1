import { FlaskConical } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Shown on every screen that displays tariff figures while the tariff data is
 * the made-up development data (mock adapter). It cannot be dismissed. The
 * service refuses synthetic data in production, so this never appears there.
 */
export function SyntheticRatesBanner({ className }: { className?: string }) {
  return (
    <div
      role="alert"
      data-testid="synthetic-rates-banner"
      className={cn("flex gap-3 rounded-xl border-2 border-dashed border-demo bg-demo-soft px-4 py-3 text-sm", className)}
    >
      <FlaskConical className="mt-0.5 size-5 shrink-0 text-demo" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-base font-bold tracking-wide text-demo uppercase">Synthetic — not real rates</p>
        <p className="text-pretty text-foreground/80">
          Every rate, charge and tax on this page is made-up test data for development. It is not any official tariff and says nothing about
          your real bill. Real rates are added only after they are checked against the official notifications.
        </p>
      </div>
    </div>
  );
}

/** Small marker next to each figure computed from synthetic rates. */
export function SyntheticBadge() {
  return (
    <Badge variant="demo" data-testid="synthetic-badge">
      <FlaskConical aria-hidden="true" />
      SYNTHETIC
    </Badge>
  );
}
