import { Gauge, LineChart, PlugZap, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { karachiNow } from "@/lib/utils/clock";
import { requireUser } from "@/modules/auth/server";
import { ReadingForm } from "@/modules/readings/components/reading-form";
import { ReadingHistory } from "@/modules/readings/components/reading-history";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Meter readings" };

async function Readings({ searchParams }: { searchParams: Promise<{ connection?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const services = getServices();
  const connections = await services.connections.list(user.id);

  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="Add a connection first"
        description="Readings belong to a meter. Add your electricity connection and its meter, then record your first reading."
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

  const requested = typeof params.connection === "string" ? params.connection : undefined;
  const selected =
    connections.find((c) => c.id === requested) ?? connections.find((c) => c.status === "active") ?? connections[0];
  if (requested && selected.id !== requested) notFound();

  const [context, history] = await Promise.all([
    services.readings.getConnectionContext(user.id, selected.id),
    services.readings.history(user.id, selected.id),
  ]);
  if (!context.ok || !history.ok) notFound();
  const meters = context.value.meters;
  const active = meters.find((m) => m.active);
  const now = karachiNow().local;

  return (
    <div className="space-y-6">
      {connections.length > 1 ? (
        <nav aria-label="Choose a connection" className="flex flex-wrap gap-2">
          {connections.map((c) => (
            <Link
              key={c.id}
              href={`/readings?connection=${c.id}`}
              aria-current={c.id === selected.id ? "page" : undefined}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                c.id === selected.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
              )}
            >
              {c.nickname}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="shadow-card lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Add a reading</CardTitle>
            <CardDescription>
              {active ? `${selected.nickname} · ${active.label}` : `${selected.nickname} has no active meter.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {active ? (
              <ReadingForm
                connectionId={selected.id}
                meter={{ id: active.id, label: active.label, registers: active.registers }}
                defaultReadAt={now}
                maxReadAt={now}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Add a meter to this connection to record readings.</p>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-card lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base font-semibold">History</CardTitle>
            <CardDescription>
              Newest first. Readings are never edited or deleted: corrections are added alongside the original.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {history.value.length === 0 ? (
              <EmptyState
                icon={Gauge}
                title="No readings yet"
                description="Your first reading is the starting point. Units are calculated from the second reading onwards."
                className="py-8"
              />
            ) : (
              <ReadingHistory
                connectionId={selected.id}
                items={history.value}
                meters={meters.map((m) => ({ id: m.id, label: m.label, registers: m.registers }))}
                maxReadAt={now}
              />
            )}
          </CardContent>
        </Card>
      </div>

      <Button asChild variant="outline">
        <Link href={`/connections/${selected.id}/timeline`}>
          <LineChart data-icon="inline-start" /> View usage timeline
        </Link>
      </Button>
    </div>
  );
}

export default function ReadingsPage({ searchParams }: PageProps<"/readings">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Meter readings"
        description="Record what your meter shows. Units and daily averages are worked out between confirmed readings."
      />
      <Suspense fallback={<PanelSkeleton lines={6} />}>
        <Readings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
