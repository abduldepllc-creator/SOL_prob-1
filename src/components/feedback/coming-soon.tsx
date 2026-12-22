import { ArrowLeft, Hourglass } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { findNavItem } from "@/config/navigation";

/** Placeholder for navigation destinations planned for a later phase. */
export function ComingSoon({ href, highlights }: { href: string; highlights: string[] }) {
  const item = findNavItem(href);
  const Icon = item.icon;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={<Badge variant="muted">Coming in a future phase</Badge>} title={item.label} description={item.description} />
      <section className="relative overflow-hidden rounded-2xl border bg-card p-8 shadow-card sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-24 -top-24 size-72 rounded-full bg-[radial-gradient(circle,oklch(0.56_0.11_178/0.12),transparent_70%)]"
        />
        <div className="relative max-w-xl space-y-6">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary">
              <Icon className="size-6" aria-hidden="true" />
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              <Hourglass className="size-4" aria-hidden="true" /> Not available yet
            </span>
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">What you&apos;ll be able to do</h2>
            <ul className="space-y-2">
              {highlights.map((h) => (
                <li key={h} className="flex gap-2.5 text-sm text-muted-foreground">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                  {h}
                </li>
              ))}
            </ul>
          </div>
          <Button asChild variant="outline">
            <Link href="/dashboard">
              <ArrowLeft data-icon="inline-start" /> Back to dashboard
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
