import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/modules/auth/server";
import { createConnectionAction } from "@/modules/connections/actions";
import { ConnectionForm } from "@/modules/connections/components/connection-form";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Add connection" };

async function NewConnectionForm() {
  await requireUser();
  const { providers, tariffCategories } = await getServices().connections.getFormOptions();
  return (
    <ConnectionForm
      mode="create"
      action={createConnectionAction}
      providers={providers}
      tariffCategories={tariffCategories}
      cancelHref="/connections"
    />
  );
}

export default function NewConnectionPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/connections" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Connections
      </Link>
      <PageHeader
        title="Add a connection"
        description="Copy the details from your latest electricity bill. You can change them at any time."
      />
      <Card className="shadow-card">
        <CardContent className="py-2 sm:px-6">
          <Suspense fallback={<PanelSkeleton lines={6} className="border-0 shadow-none" />}>
            <NewConnectionForm />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
