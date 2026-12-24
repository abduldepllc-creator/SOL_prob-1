import { ArrowLeft, Calculator, Gauge, History, Lock, ReceiptText, Replace, Target, TrendingUp, Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDateTime } from "@/lib/utils/format";
import { requireUser } from "@/modules/auth/server";
import { ConnectionDetailActions } from "@/modules/connections/components/connection-actions";
import { ConnectionStatusBadge } from "@/modules/connections/components/connection-status-badge";
import { METER_TYPE_LABELS, METERING_MODE_LABELS, REGISTER_LABELS, RESIDENTIAL_STATUS_LABELS } from "@/modules/connections/labels";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Connection" };

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium sm:col-span-2">{children}</dd>
    </div>
  );
}

async function ConnectionDetail({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const result = await getServices().connections.get(user.id, id);
  if (!result.ok) notFound();
  const c = result.value;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {c.nickname} <ConnectionStatusBadge status={c.status} />
          </span>
        }
        description={c.provider ? `${c.provider.name} (${c.provider.code})` : "Provider unavailable"}
        actions={<ConnectionDetailActions connectionId={c.id} nickname={c.nickname} status={c.status} />}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="min-w-0 shadow-card xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Connection details</CardTitle>
            <CardDescription>As entered from your bill.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Detail label="Reference number">
                <span className="inline-flex items-center gap-2 font-mono">
                  <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  {c.referenceNumberMasked}
                </span>
                <span className="mt-0.5 block text-xs font-normal text-muted-foreground">Stored encrypted.</span>
              </Detail>
              <Detail label="Provider">{c.provider ? `${c.provider.code} · ${c.provider.name}` : "—"}</Detail>
              <Detail label="Tariff category">{c.tariffCategory?.name ?? "—"}</Detail>
              {c.tariffCategory?.code === "RESIDENTIAL" ? (
                <Detail label="Residential status">
                  {c.residentialStatus ? RESIDENTIAL_STATUS_LABELS[c.residentialStatus] : "Not confirmed"}
                  {!c.residentialStatus && c.residentialStatusHint ? (
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                      Your earlier category suggested {RESIDENTIAL_STATUS_LABELS[c.residentialStatusHint]}. Confirm it from your bill.
                    </span>
                  ) : null}
                </Detail>
              ) : null}
              <Detail label="Prepaid / net metering">
                {c.isPrepaid ? "Prepaid" : "Not prepaid"} · {c.hasNetMetering ? "Net metering" : "No net metering"}
              </Detail>
              <Detail label="Meter type">{METER_TYPE_LABELS[c.meterType]}</Detail>
              <Detail label="Sanctioned load">
                <span className="numeric">{c.sanctionedLoadKw ? `${formatDecimal(c.sanctionedLoadKw)} kW` : "Not provided"}</span>
              </Detail>
              {c.meter ? (
                <>
                  <Detail label="Metering">
                    {METERING_MODE_LABELS[c.meter.meteringMode]}
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      {c.meter.registers.map((r) => (
                        <Badge key={r} variant="outline">
                          {REGISTER_LABELS[r]} register
                        </Badge>
                      ))}
                    </span>
                  </Detail>
                  <Detail label="Meter multiplier">
                    <span className="numeric">{formatDecimal(c.meter.multiplier)}×</span>
                    {c.meter.settingsLocked ? (
                      <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-muted-foreground">
                        <Lock className="size-3" aria-hidden="true" /> Metering mode and multiplier are locked because this meter has readings.
                      </span>
                    ) : null}
                  </Detail>
                  {c.meter.serialNumber ? (
                    <Detail label="Meter serial number">
                      <span className="font-mono">{c.meter.serialNumber}</span>
                    </Detail>
                  ) : null}
                </>
              ) : (
                <Detail label="Meter">No active meter</Detail>
              )}
              <Detail label="Added">{formatDateTime(c.createdAt)}</Detail>
              <Detail label="Last updated">{formatDateTime(c.updatedAt)}</Detail>
            </dl>
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold">This connection</CardTitle>
            <CardDescription>Readings, bills and meter history.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1">
              {[
                { icon: History, href: `/connections/${c.id}/timeline`, title: "Timeline & usage", text: "Readings, bills and meter changes with usage charts." },
                { icon: Calculator, href: `/connections/${c.id}/estimate`, title: "Bill estimate", text: "Estimated charges before taxes for the current cycle." },
                { icon: TrendingUp, href: `/forecast?connection=${c.id}`, title: "Forecast", text: "Expected units for the whole cycle: low, likely and high." },
                { icon: Target, href: `/budget?connection=${c.id}`, title: "Unit budget", text: "A units budget per billing cycle." },
                { icon: Gauge, href: `/readings?connection=${c.id}`, title: "Record a reading", text: "Add a meter reading, with an optional photo." },
                { icon: ReceiptText, href: `/bills/new?connection=${c.id}`, title: "Add a bill", text: "Upload a photo or PDF, or enter it manually." },
                { icon: Replace, href: `/connections/${c.id}/meter/replace`, title: "Replace meter", text: "The provider installed a new meter." },
                { icon: Wrench, href: `/connections/${c.id}/meter/correct`, title: "Correct meter settings", text: "Metering mode or multiplier was entered wrongly." },
              ].map(({ icon: Icon, href, title, text }) => (
                <li key={title}>
                  <Link href={href} className="flex gap-3 rounded-lg p-2 transition-colors hover:bg-muted focus-visible:bg-muted">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium">{title}</span>
                      <span className="block text-xs text-muted-foreground">{text}</span>
                    </span>
                  </Link>
                </li>
              ))}
              <li className="flex gap-3 p-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <TrendingUp className="size-4" aria-hidden="true" />
                </span>
                <span className="space-y-0.5">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    Forecast <Badge variant="muted">Future feature</Badge>
                  </span>
                  <span className="block text-xs text-muted-foreground">Expected units before the bill arrives.</span>
                </span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function ConnectionDetailPage({ params }: PageProps<"/connections/[id]">) {
  return (
    <div className="space-y-6">
      <Link href="/connections" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Connections
      </Link>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <ConnectionDetail params={params} />
      </Suspense>
    </div>
  );
}
