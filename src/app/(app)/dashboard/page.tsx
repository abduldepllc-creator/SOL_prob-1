import { Gauge, PlugZap, Plus, ReceiptText, WalletCards, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ConsumptionChart } from "@/components/dashboard/consumption-chart";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { StatCard } from "@/components/dashboard/stat-card";
import { DemoNotice, IllustrativeBadge } from "@/components/feedback/demo-label";
import { CardGridSkeleton, EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPaisa } from "@/domain/shared/money";
import { formatInteger, formatTenths } from "@/lib/utils/format";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Dashboard" };

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Karachi" }).format(new Date()),
  );
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

async function DashboardContent() {
  const user = await requireUser();
  const data = await getServices().dashboard.getDashboard(user.id);
  const { illustration: demo, connections } = data;
  const hasConnections = connections.total > 0;
  const firstName = data.displayName.split(" ")[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Dashboard"
        title={`${greeting()}, ${firstName}`}
        description={
          data.primaryConnection
            ? `Here's an overview of your electricity. Primary connection: ${data.primaryConnection.nickname}.`
            : "Here's an overview of your electricity."
        }
        actions={
          <Button asChild>
            <Link href="/connections/new">
              <Plus data-icon="inline-start" /> Add connection
            </Link>
          </Button>
        }
      />

      <DemoNotice title="You're viewing demonstration figures">
        Consumption, forecast and bill numbers marked <strong>Illustrative</strong> are examples that show what
        BijliWise will calculate once meter readings and bills are added in upcoming releases. They are not based
        on your meter, your bill or any official tariff.
      </DemoNotice>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={PlugZap}
          label="Connections"
          value={formatInteger(connections.total)}
          detail={
            hasConnections
              ? `${connections.active} active · ${connections.inactive} inactive`
              : "Add your first electricity connection"
          }
          footer={
            <Link href="/connections" className="text-[0.8125rem] font-medium text-primary hover:underline">
              Manage connections →
            </Link>
          }
        />
        <StatCard
          illustrative
          icon={Gauge}
          label="Units this cycle"
          badge={<IllustrativeBadge />}
          value={
            <>
              {formatInteger(demo.unitsSoFar)} <span className="text-base font-semibold text-muted-foreground">kWh</span>
            </>
          }
          detail={`Day ${demo.dayOfCycle} of ${demo.cycleLength} · ${formatTenths(demo.dailyAverageTenths)} kWh/day average`}
        />
        <StatCard
          illustrative
          icon={ReceiptText}
          label="Estimated bill"
          badge={<IllustrativeBadge />}
          value={formatPaisa(demo.estimatedBill.expected)}
          detail={`Range ${formatPaisa(demo.estimatedBill.low)} – ${formatPaisa(demo.estimatedBill.high)}. Not an official bill.`}
        />
        <StatCard
          icon={WalletCards}
          label="Monthly budget"
          value={<span className="text-xl text-muted-foreground">Not set</span>}
          detail="Set a monthly budget and get a daily unit allowance."
          footer={<Badge variant="muted">Coming in a future phase</Badge>}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="demo-hatch border-dashed shadow-card ring-0 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Daily consumption</CardTitle>
            <CardDescription>
              Example cycle · expected {formatInteger(demo.projectedUnits.expected)} kWh (range{" "}
              {formatInteger(demo.projectedUnits.low)}–{formatInteger(demo.projectedUnits.high)} kWh)
            </CardDescription>
            <CardAction>
              <IllustrativeBadge />
            </CardAction>
          </CardHeader>
          <CardContent>
            <ConsumptionChart
              days={demo.days}
              caption={`Illustrative daily consumption for an example ${demo.cycleLength}-day billing cycle. ${demo.dayOfCycle} days recorded, remaining days projected.`}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Get set up</CardTitle>
              <CardDescription>A few steps to start understanding your electricity.</CardDescription>
            </CardHeader>
            <CardContent>
              <SetupChecklist
                steps={[
                  { title: "Add your electricity connection", description: "Provider, reference number and meter details.", done: hasConnections, href: "/connections/new" },
                  { title: "Record a meter reading", description: "Start your personal consumption timeline.", done: false, comingSoon: true },
                  { title: "Add your latest bill", description: "Upload a photo or PDF, or enter it manually.", done: false, comingSoon: true },
                  { title: "Set a monthly budget", description: "Get a daily unit allowance.", done: false, comingSoon: true },
                ]}
              />
            </CardContent>
          </Card>

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Recent activity</CardTitle>
            </CardHeader>
            <CardContent>
              <RecentActivity items={data.recentActivity} />
            </CardContent>
          </Card>
        </div>
      </div>

      {!hasConnections ? (
        <EmptyState
          icon={Zap}
          title="Add your first connection"
          description="Connections are the electricity meters you want to track — your home, your shop or your parents' house."
          action={
            <Button asChild>
              <Link href="/connections/new">
                <Plus data-icon="inline-start" /> Add connection
              </Link>
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <PanelSkeleton lines={1} className="border-0 bg-transparent p-0 shadow-none" />
      <CardGridSkeleton />
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelSkeleton className="h-80 lg:col-span-2" lines={6} />
        <PanelSkeleton className="h-80" lines={5} />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
