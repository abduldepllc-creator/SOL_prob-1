import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { BillForm } from "@/modules/bills/components/bill-form";
import { billFormConnections } from "@/modules/bills/form-options";
import { valuesFromBill } from "@/modules/bills/form-model";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Edit bill" };

async function EditBill({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const services = getServices();
  const [bill, connections, options] = await Promise.all([
    services.bills.get(user.id, id),
    services.connections.list(user.id),
    services.connections.getFormOptions(),
  ]);
  if (!bill.ok) notFound();
  const b = bill.value;
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit bill · ${monthLabel(b.billingMonth)}`}
        description={
          b.entryMethod === "document"
            ? "Values you change are recorded as corrected by you."
            : "Update the values to match your bill."
        }
      />
      <Card className="shadow-card">
        <CardContent className="py-6 sm:px-6">
          <BillForm
            mode="edit"
            billId={b.id}
            connections={billFormConnections(connections)}
            tariffs={options.tariffCategories.map((t) => ({ id: t.id, name: t.name }))}
            initialValues={valuesFromBill(b)}
            cancelHref={`/bills/${b.id}`}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export default function EditBillPage({ params }: PageProps<"/bills/[id]/edit">) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/bills" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Bills
      </Link>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <EditBill params={params} />
      </Suspense>
    </div>
  );
}
