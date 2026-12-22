import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { karachiNow } from "@/lib/utils/clock";
import { requireUser } from "@/modules/auth/server";
import { replaceMeterAction } from "@/modules/readings/actions";
import { ReplaceMeterForm } from "@/modules/readings/components/meter-change-forms";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Replace meter" };

async function ReplaceMeter({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const context = await getServices().readings.getConnectionContext(user.id, id);
  if (!context.ok) notFound();
  const active = context.value.meters.find((m) => m.active);
  if (!active) notFound();
  const now = karachiNow();
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Replace meter · ${context.value.connection.nickname}`}
        description="Use this when the electricity company installs a new meter. The old meter is closed with its final reading and the new one starts from its opening reading."
      />
      <Card className="shadow-card">
        <CardContent className="py-2 sm:px-6">
          <ReplaceMeterForm
            action={replaceMeterAction.bind(null, id)}
            oldMeter={{ id: active.id, label: active.label, registers: active.registers, meteringMode: active.meteringMode, multiplier: active.multiplier }}
            today={now.date}
            now={now.local}
            cancelHref={`/connections/${id}`}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export default function ReplaceMeterPage({ params }: PageProps<"/connections/[id]/meter/replace">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Suspense fallback={<span className="block h-5" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <ReplaceMeter params={params} />
      </Suspense>
    </div>
  );
}

async function BackLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Link href={`/connections/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> Connection
    </Link>
  );
}
