import { FileText, PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/server";
import { one, type Query } from "@/modules/estimates/cycle-view";
import { BillPicker, BillSummary, ComparisonSection, FindingList, HowItWorks } from "@/modules/investigator/investigation-view";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Bill investigator" };

async function Investigator({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  const result = await getServices().investigator.view(user.id, { connectionId: one(query.connection), billId: one(query.bill) });
  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") notFound();
    throw new Error(result.error.message);
  }
  const view = result.value;
  if (!view.connection) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add a connection and two bills to see what changed between them."
        action={
          <Button asChild>
            <Link href="/connections/new">Add connection</Link>
          </Button>
        }
      />
    );
  }
  const connectionNav =
    view.connections.length > 1 ? (
      <nav aria-label="Choose a connection" className="flex flex-wrap gap-2">
        {view.connections.map((c) => (
          <Link
            key={c.id}
            href={`/investigator?connection=${c.id}`}
            aria-current={c.id === view.connection!.id ? "page" : undefined}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
              c.id === view.connection!.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
          >
            {c.nickname}
          </Link>
        ))}
      </nav>
    ) : null;
  if (!view.investigation) {
    return (
      <div className="space-y-6">
        {connectionNav}
        <EmptyState
          icon={FileText}
          title="No bills yet"
          description="Add your bills to see what changed from one bill to the next."
          action={
            <Button asChild>
              <Link href={`/bills/new?connection=${view.connection.id}`}>Add bill</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const inv = view.investigation;
  return (
    <div className="space-y-6">
      {connectionNav}
      <BillPicker bills={view.bills} selectedId={inv.bill.id} connectionId={view.connection.id} />
      <BillSummary investigation={inv} />
      <FindingList findings={inv.findings} testId="findings-bill" />
      {inv.comparisons.map((c) => (
        <ComparisonSection key={c.kind} c={c} />
      ))}
      {view.synthetic ? (
        <p className="text-xs text-muted-foreground">Tariff notes on this page use synthetic test tariffs (development data).</p>
      ) : null}
      <HowItWorks />
    </div>
  );
}

export default function InvestigatorPage({ searchParams }: PageProps<"/investigator">) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Understand"
        title="Bill investigator"
        description="What changed from one bill to the next, and why: units per day, billing days, charges and anything not explained."
      />
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Investigator searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
