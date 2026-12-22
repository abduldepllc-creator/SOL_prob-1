import { Info, PlugZap, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/modules/auth/server";
import { ConnectionsList } from "@/modules/connections/components/connections-list";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Connections" };

async function ConnectionsContent() {
  const user = await requireUser();
  const connections = await getServices().connections.list(user.id);

  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add the electricity connections you want to track — your home, your shop or a family member's house."
        action={
          <Button asChild>
            <Link href="/connections/new">
              <Plus data-icon="inline-start" /> Add your first connection
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ConnectionsList connections={connections} />
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
        Provider and tariff category lists are reference information only. They do not contain verified tariff
        rates.
      </p>
    </div>
  );
}

export default function ConnectionsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Connections"
        description="Every electricity meter you track. Reference numbers are encrypted and only shown masked."
        actions={
          <Button asChild>
            <Link href="/connections/new">
              <Plus data-icon="inline-start" /> Add connection
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<PanelSkeleton lines={5} />}>
        <ConnectionsContent />
      </Suspense>
    </div>
  );
}
