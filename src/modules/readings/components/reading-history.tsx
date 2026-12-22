"use client";

import { Camera, History, PencilLine } from "lucide-react";
import { useCallback, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MeterRegisterKind } from "@/domain/connections/types";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDateTime } from "@/lib/utils/format";
import type { ReadingHistoryItem } from "@/services/reading-service";

import { ReadingForm, type ReadingFormMeter } from "./reading-form";

const REGISTER_LABELS: Record<MeterRegisterKind, string> = {
  total: "Total",
  peak: "Peak",
  off_peak: "Off-peak",
  import: "Import",
  export: "Export",
};

const KIND_LABELS: Record<ReadingHistoryItem["kind"], string> = {
  regular: "Reading",
  opening: "Opening reading (new meter)",
  closing: "Final reading (old meter)",
};

function units(value: string | null) {
  if (value === null) return null;
  return Number(value).toLocaleString("en-PK", { maximumFractionDigits: 1 });
}

/** Converts an ISO instant to "YYYY-MM-DDTHH:mm" in Pakistan time (UTC+5, no daylight saving). */
function toKarachiLocal(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(0, 16);
}

export function ReadingHistory({
  connectionId,
  items,
  meters,
  maxReadAt,
}: {
  connectionId: string;
  items: ReadingHistoryItem[];
  meters: ReadingFormMeter[];
  maxReadAt: string;
}) {
  const [correcting, setCorrecting] = useState<ReadingHistoryItem | null>(null);
  const close = useCallback(() => setCorrecting(null), []);
  const meter = correcting ? meters.find((m) => m.id === correcting.meterId) : undefined;

  return (
    <>
      <ol className="divide-y" aria-label="Reading history, newest first">
        {items.map((item) => {
          const superseded = item.supersededById !== null;
          const unconfirmed = item.status === "unconfirmed" && !superseded;
          return (
            <li key={item.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between" data-testid="reading-row">
              <div className={superseded ? "space-y-1 opacity-60" : "space-y-1"}>
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <time dateTime={item.readAt}>{formatDateTime(item.readAt)}</time>
                  {item.kind !== "regular" ? <Badge variant="secondary">{KIND_LABELS[item.kind]}</Badge> : null}
                  {superseded ? <Badge variant="outline">Replaced by a correction</Badge> : null}
                  {item.supersedesId ? <Badge variant="outline">Correction</Badge> : null}
                  {unconfirmed ? <Badge variant="destructive">Unconfirmed — not used in calculations</Badge> : null}
                  {item.unusual && item.effective ? <Badge variant="outline">Unusually high</Badge> : null}
                </div>
                <p className={superseded ? "numeric text-sm line-through" : "numeric text-sm"}>
                  {item.values.map((v) => (
                    <span key={v.register} className="mr-3 inline-block">
                      {item.values.length > 1 ? `${REGISTER_LABELS[v.register]}: ` : ""}
                      {formatDecimal(v.value)}
                      {v.rolledOver ? " (dial rolled over)" : ""}
                    </span>
                  ))}
                </p>
                <p className="text-xs text-muted-foreground">
                  {item.meterLabel}
                  {item.unitsSincePrevious !== null && item.effective
                    ? ` · ${units(item.unitsSincePrevious)} kWh since previous · ${units(item.dailyAverage)} kWh/day`
                    : item.effective && item.kind !== "closing"
                      ? " · Starting point for this meter"
                      : ""}
                </p>
                {item.correctionReason ? <p className="text-xs text-muted-foreground">Reason: {item.correctionReason}</p> : null}
                {item.notes ? <p className="text-xs text-muted-foreground">Note: {item.notes}</p> : null}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {item.photoDocumentId ? (
                  <Button asChild variant="ghost" size="sm">
                    <a href={`/api/files/${item.photoDocumentId}`} target="_blank" rel="noopener noreferrer">
                      <Camera data-icon="inline-start" /> Photo
                    </a>
                  </Button>
                ) : null}
                {!superseded && item.kind === "regular" ? (
                  <Button variant="outline" size="sm" onClick={() => setCorrecting(item)}>
                    <PencilLine data-icon="inline-start" />
                    {unconfirmed ? "Confirm or correct" : "Correct"}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <Dialog open={correcting !== null} onOpenChange={(open) => (open ? null : close())}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="size-4" aria-hidden="true" /> Correct this reading
            </DialogTitle>
            <DialogDescription>
              Readings are never edited. Your correction is saved as a new entry and the original stays visible in the
              history.
            </DialogDescription>
          </DialogHeader>
          {correcting && meter ? (
            <ReadingForm
              connectionId={connectionId}
              meter={meter}
              defaultReadAt={toKarachiLocal(correcting.readAt)}
              maxReadAt={maxReadAt}
              correcting={{
                id: correcting.id,
                readAt: toKarachiLocal(correcting.readAt),
                values: Object.fromEntries(correcting.values.map((v) => [v.register, formatDecimal(v.value)])),
              }}
              onDone={close}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
