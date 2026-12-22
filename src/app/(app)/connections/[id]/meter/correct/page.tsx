import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils/format";
import { requireUser } from "@/modules/auth/server";
import { METERING_MODE_LABELS } from "@/modules/connections/labels";
import { correctMeterSettingAction } from "@/modules/readings/actions";
import { CorrectMeterSettingForm } from "@/modules/readings/components/meter-change-forms";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Correct meter settings" };

const SETTING_LABELS = { metering_mode: "Metering mode", multiplier: "Multiplier" } as const;

function settingValue(setting: keyof typeof SETTING_LABELS, value: string) {
  return setting === "metering_mode" ? (METERING_MODE_LABELS[value as keyof typeof METERING_MODE_LABELS] ?? value) : value;
}

async function CorrectMeter({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const services = getServices();
  const [context, corrections] = await Promise.all([
    services.readings.getConnectionContext(user.id, id),
    services.readings.settingCorrections(user.id, id),
  ]);
  if (!context.ok) notFound();
  const active = context.value.meters.find((m) => m.active);
  if (!active) notFound();
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Correct meter settings · ${context.value.connection.nickname}`}
        description="Fix a metering mode or multiplier that was entered wrongly. This is recorded and recalculates past usage."
      />
      <Card className="shadow-card">
        <CardContent className="py-6 sm:px-6">
          <CorrectMeterSettingForm
            action={correctMeterSettingAction.bind(null, id)}
            meter={{ id: active.id, label: active.label, meteringMode: active.meteringMode, multiplier: active.multiplier }}
            cancelHref={`/connections/${id}`}
          />
        </CardContent>
      </Card>
      {corrections.length > 0 ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Correction history</CardTitle>
            <CardDescription>Every correction is kept.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {corrections.map((c) => (
                <li key={c.id} className="py-3">
                  <p className="font-medium">
                    {SETTING_LABELS[c.setting]}: {settingValue(c.setting, c.oldValue)} → {settingValue(c.setting, c.newValue)}
                  </p>
                  <p className="text-muted-foreground">
                    {formatDateTime(c.createdAt)} · {c.reason}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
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

export default function CorrectMeterPage({ params }: PageProps<"/connections/[id]/meter/correct">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Suspense fallback={<span className="block h-5" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <CorrectMeter params={params} />
      </Suspense>
    </div>
  );
}
