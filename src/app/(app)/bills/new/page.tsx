import { ArrowLeft, PlugZap, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/modules/auth/server";
import { NewBillFlow } from "@/modules/bills/components/new-bill-flow";
import { billFormConnections } from "@/modules/bills/form-options";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Add bill" };

async function NewBill({ searchParams }: { searchParams: Promise<{ connection?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const services = getServices();
  const [connections, options] = await Promise.all([services.connections.list(user.id), services.connections.getFormOptions()]);
  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="Add a connection first"
        description="A bill belongs to one of your electricity connections."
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
  const requested = typeof params.connection === "string" ? params.connection : "";
  const initial = connections.find((c) => c.id === requested) ?? connections.find((c) => c.status === "active") ?? connections[0];
  return (
    <NewBillFlow
      connections={billFormConnections(connections)}
      tariffs={options.tariffCategories.map((t) => ({ id: t.id, name: t.name }))}
      initialConnectionId={initial.id}
    />
  );
}

export default function NewBillPage({ searchParams }: PageProps<"/bills/new">) {
  return (
    <div className="space-y-6">
      <Link href="/bills" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Bills
      </Link>
      <PageHeader title="Add a bill" description="Upload your bill to fill in the details automatically, or type them in yourself." />
      <Suspense fallback={<PanelSkeleton lines={6} />}>
        <NewBill searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
