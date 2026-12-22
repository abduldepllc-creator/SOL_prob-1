import Link from "next/link";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDecimal } from "@/domain/shared/decimal";
import type { ConnectionView } from "@/services/connection-service";

import { METER_TYPE_LABELS, METERING_MODE_SHORT_LABELS } from "../labels";
import { ConnectionRowMenu } from "./connection-actions";
import { ConnectionStatusBadge } from "./connection-status-badge";

function ProviderChip({ code }: { code: string }) {
  return (
    <span className="inline-flex h-6 items-center rounded-md bg-ink px-2 text-[0.6875rem] font-bold tracking-wide text-white">
      {code}
    </span>
  );
}

function meterSummary(c: ConnectionView) {
  const phase = METER_TYPE_LABELS[c.meterType];
  return c.meter ? `${phase} · ${METERING_MODE_SHORT_LABELS[c.meter.meteringMode]}` : phase;
}

/** Responsive list: cards on small screens, a table from md upwards. */
export function ConnectionsList({ connections }: { connections: ConnectionView[] }) {
  return (
    <>
      <ul className="grid gap-3 md:hidden">
        {connections.map((c) => (
          <li key={c.id} className="rounded-2xl border bg-card p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/connections/${c.id}`} className="min-w-0 space-y-1.5 outline-none focus-visible:underline">
                <span className="flex items-center gap-2">
                  {c.provider ? <ProviderChip code={c.provider.code} /> : null}
                  <ConnectionStatusBadge status={c.status} />
                </span>
                <span className="block truncate font-semibold text-ink">{c.nickname}</span>
                <span className="block font-mono text-xs text-muted-foreground">{c.referenceNumberMasked}</span>
              </Link>
              <ConnectionRowMenu connectionId={c.id} nickname={c.nickname} status={c.status} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Tariff</dt>
                <dd className="font-medium">{c.tariffCategory?.name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Meter</dt>
                <dd className="font-medium">{meterSummary(c)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-hidden rounded-2xl border bg-card shadow-card md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="ps-5">Connection</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead>Tariff category</TableHead>
              <TableHead>Meter</TableHead>
              <TableHead className="text-end">Load</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12 pe-5">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {connections.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="ps-5">
                  <Link href={`/connections/${c.id}`} className="block font-semibold text-ink hover:text-primary hover:underline">
                    {c.nickname}
                  </Link>
                  <span className="font-mono text-xs text-muted-foreground">{c.referenceNumberMasked}</span>
                </TableCell>
                <TableCell>{c.provider ? <ProviderChip code={c.provider.code} /> : "—"}</TableCell>
                <TableCell className="text-muted-foreground">{c.tariffCategory?.name ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{meterSummary(c)}</TableCell>
                <TableCell className="numeric text-end text-muted-foreground">
                  {c.sanctionedLoadKw ? `${formatDecimal(c.sanctionedLoadKw)} kW` : "—"}
                </TableCell>
                <TableCell>
                  <ConnectionStatusBadge status={c.status} />
                </TableCell>
                <TableCell className="pe-5 text-end">
                  <ConnectionRowMenu connectionId={c.id} nickname={c.nickname} status={c.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
