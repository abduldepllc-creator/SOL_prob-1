import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/modules/auth/server";
import { updateConnectionAction } from "@/modules/connections/actions";
import { ConnectionForm } from "@/modules/connections/components/connection-form";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Edit connection" };

async function EditConnection({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const services = getServices();
  const [result, options] = await Promise.all([
    services.connections.get(user.id, id),
    services.connections.getFormOptions(),
  ]);
  if (!result.ok) notFound();
  const c = result.value;

  return (
    <div className="space-y-6">
      <PageHeader title={`Edit ${c.nickname}`} description="Update the details to match your latest bill." />
      <Card className="shadow-card">
        <CardContent className="py-2 sm:px-6">
          <ConnectionForm
            mode="edit"
            action={updateConnectionAction.bind(null, c.id)}
            providers={options.providers}
            tariffCategories={options.tariffCategories}
            maskedReferenceNumber={c.referenceNumberMasked}
            cancelHref={`/connections/${c.id}`}
            meterSettingsLockedFor={c.meter?.settingsLocked ? c.id : undefined}
            initialValues={{
              nickname: c.nickname,
              providerId: c.provider?.id ?? "",
              tariffCategoryId: c.tariffCategory?.id ?? "",
              referenceNumber: "",
              meterType: c.meterType,
              meteringMode: c.meter?.meteringMode ?? "standard",
              sanctionedLoadKw: c.sanctionedLoadKw ?? "",
              meterMultiplier: c.meter?.multiplier ?? "1",
              status: c.status,
              residentialStatus: c.residentialStatus ?? "",
              isPrepaid: c.isPrepaid ? "yes" : "no",
              hasNetMetering: c.hasNetMetering ? "yes" : "no",
            }}
            residentialStatusHint={c.residentialStatusHint}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export default function EditConnectionPage({ params }: PageProps<"/connections/[id]/edit">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/connections" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Connections
      </Link>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <EditConnection params={params} />
      </Suspense>
    </div>
  );
}
