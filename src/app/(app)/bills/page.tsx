import { AlertTriangle, FileText, Plus, ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { NativeSelect } from "@/components/forms/native-select";
import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDate } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Bills" };

type Search = { connection?: string | string[]; from?: string | string[]; to?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Bills({ searchParams }: { searchParams: Promise<Search> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const services = getServices();
  const filter = { connectionId: one(params.connection) || undefined, from: one(params.from) || undefined, to: one(params.to) || undefined };
  const [connections, bills] = await Promise.all([services.connections.list(user.id), services.bills.list(user.id, filter)]);
  const filtered = Boolean(filter.connectionId || filter.from || filter.to);

  if (connections.length === 0) {
    return (
      <EmptyState
        icon={ReceiptText}
        title="Add a connection first"
        description="Bills belong to an electricity connection. Add yours, then upload or enter your first bill."
        action={
          <Button asChild>
            <Link href="/connections/new">
              <Plus data-icon="inline-start" /> Add connection
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      <form method="get" action="/bills" className="flex flex-wrap items-end gap-3" aria-label="Filter bills">
        <div className="space-y-1.5">
          <Label htmlFor="bills-filter-connection">Connection</Label>
          <NativeSelect id="bills-filter-connection" name="connection" defaultValue={filter.connectionId ?? ""} className="w-48">
            <option value="">All connections</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bills-filter-from">From month</Label>
          <Input id="bills-filter-from" type="month" name="from" defaultValue={filter.from ?? ""} className="w-40" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bills-filter-to">To month</Label>
          <Input id="bills-filter-to" type="month" name="to" defaultValue={filter.to ?? ""} className="w-40" />
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
        {filtered ? (
          <Button asChild variant="ghost">
            <Link href="/bills">Clear</Link>
          </Button>
        ) : null}
      </form>

      {bills.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={filtered ? "No bills match these filters" : "No bills yet"}
          description={filtered ? "Try a different connection or month range." : "Upload a photo or PDF of your bill, or type it in. Manual entry always works."}
          action={
            filtered ? undefined : (
              <Button asChild>
                <Link href="/bills/new">
                  <Plus data-icon="inline-start" /> Add bill
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <Card className="shadow-card">
          <CardContent className="px-0 py-0">
            <ul className="divide-y" aria-label="Bills, newest first">
              {bills.map((b) => (
                <li key={b.id}>
                  <Link
                    href={`/bills/${b.id}`}
                    className="flex flex-col gap-1 px-5 py-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
                    data-testid="bill-row"
                  >
                    <div className="space-y-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {monthLabel(b.billingMonth)}
                        <span className="text-sm font-normal text-muted-foreground">· {b.connection.nickname}</span>
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {b.dueDate ? <span>Due {formatDate(b.dueDate)}</span> : null}
                        {b.unitsBilled ? <span className="numeric">{formatDecimal(b.unitsBilled)} units</span> : null}
                        {b.hasDocument ? (
                          <span className="inline-flex items-center gap-1">
                            <FileText className="size-3" aria-hidden="true" /> File attached
                          </span>
                        ) : null}
                        {b.warningCount > 0 ? (
                          <Badge variant="warning">
                            <AlertTriangle aria-hidden="true" /> {b.warningCount} to check
                          </Badge>
                        ) : null}
                      </p>
                    </div>
                    <p className="numeric text-base font-semibold">{formatRupees(b.amountPayablePaisa, false)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function BillsPage({ searchParams }: PageProps<"/bills">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Bills"
        description="Your official electricity bills. Amounts are exactly as entered; nothing is estimated here."
        actions={
          <Button asChild>
            <Link href="/bills/new">
              <Plus data-icon="inline-start" /> Add bill
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<PanelSkeleton lines={6} />}>
        <Bills searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
