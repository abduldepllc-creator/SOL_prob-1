import { AlertTriangle, ArrowLeft, FileText, Pencil, SearchCheck, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BillTrackedField } from "@/domain/bills/types";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDate } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { DeleteBillButton } from "@/modules/bills/components/delete-bill-button";
import { LINE_ITEM_TYPE_LABELS, REGISTER_LABELS, SOURCE_LABELS } from "@/modules/bills/labels";
import { getServices } from "@/services";
import type { BillView } from "@/services/bill-service";

export const metadata: Metadata = { title: "Bill" };

function Source({ bill, field }: { bill: BillView; field: BillTrackedField }) {
  if (bill.entryMethod !== "document") return null;
  const source = bill.fieldSources[field] ?? "manual";
  return (
    <Badge variant={source === "extracted" ? "info" : source === "corrected" ? "warning" : "muted"} className="ml-2 align-middle">
      {SOURCE_LABELS[source]}
    </Badge>
  );
}

function Row({ label, children, bill, field }: { label: string; children: React.ReactNode; bill: BillView; field: BillTrackedField }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium sm:col-span-2">
        {children}
        <Source bill={bill} field={field} />
      </dd>
    </div>
  );
}

async function Bill({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const result = await getServices().bills.get(user.id, id);
  if (!result.ok) notFound();
  const b = result.value;
  const label = `${monthLabel(b.billingMonth)} · ${b.connection.nickname}`;
  const lineTotal = b.lineItems.reduce((s, li) => s + li.amountPaisa, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Bill"
        title={monthLabel(b.billingMonth)}
        description={
          <>
            <Link href={`/connections/${b.connection.id}/timeline`} className="hover:underline">
              {b.connection.nickname}
            </Link>{" "}
            · {b.entryMethod === "document" ? (b.extraction ? "Read from a document and checked by you" : "Entered by you, with the bill attached") : "Entered manually"}
          </>
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/investigator?connection=${b.connection.id}&bill=${b.id}`}>
                <SearchCheck data-icon="inline-start" /> What changed?
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/bills/${b.id}/edit`}>
                <Pencil data-icon="inline-start" /> Edit
              </Link>
            </Button>
            <DeleteBillButton billId={b.id} label={label} />
          </>
        }
      />

      {b.warnings.length > 0 ? (
        <div role="status" className="space-y-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4" aria-hidden="true" /> Worth double-checking
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {b.warnings.map((w) => (
              <li key={w.code}>{w.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                <Row label="Amount payable" bill={b} field="amountPayable">
                  <span className="numeric text-base">{formatRupees(b.amountPayablePaisa)}</span>
                </Row>
                <Row label="After due date" bill={b} field="amountAfterDueDate">
                  <span className="numeric">{b.amountAfterDueDatePaisa === null ? "—" : formatRupees(b.amountAfterDueDatePaisa)}</span>
                </Row>
                <Row label="Units billed" bill={b} field="unitsBilled">
                  <span className="numeric">{b.unitsBilled ? `${formatDecimal(b.unitsBilled)} kWh` : "—"}</span>
                </Row>
                {b.mdiKw ? (
                  <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
                    <dt className="text-sm text-muted-foreground">Maximum demand (MDI)</dt>
                    <dd className="numeric text-sm font-medium sm:col-span-2">{formatDecimal(b.mdiKw)} kW</dd>
                  </div>
                ) : null}
                {b.readingEstimated !== null ? (
                  <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
                    <dt className="text-sm text-muted-foreground">Reading</dt>
                    <dd className="text-sm font-medium sm:col-span-2">
                      {b.readingEstimated ? "Estimated (as the bill says)" : "Read from the meter"}
                    </dd>
                  </div>
                ) : null}
                <Row label="Issue date" bill={b} field="issueDate">
                  {b.issueDate ? formatDate(b.issueDate) : "—"}
                </Row>
                <Row label="Reading date" bill={b} field="readingDate">
                  {b.readingDate ? formatDate(b.readingDate) : "—"}
                </Row>
                <Row label="Due date" bill={b} field="dueDate">
                  {b.dueDate ? formatDate(b.dueDate) : "—"}
                </Row>
                <Row label="Tariff category" bill={b} field="tariffCategoryId">
                  {b.tariffCategory?.name ?? "—"}
                </Row>
                <Row label="Meter readings on the bill" bill={b} field="registers">
                  {b.registers.length === 0 ? (
                    "—"
                  ) : (
                    <span className="block space-y-0.5">
                      {b.registers.map((r) => (
                        <span key={r.register} className="numeric block">
                          {b.registers.length > 1 ? `${REGISTER_LABELS[r.register as keyof typeof REGISTER_LABELS] ?? r.register}: ` : ""}
                          {r.previousReading ? formatDecimal(r.previousReading) : "?"} → {r.currentReading ? formatDecimal(r.currentReading) : "?"}
                        </span>
                      ))}
                      {b.multiplier !== "1.0000" ? <span className="block text-xs text-muted-foreground">Meter multiplier {formatDecimal(b.multiplier)}</span> : null}
                    </span>
                  )}
                </Row>
              </dl>
            </CardContent>
          </Card>

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                Charges <Source bill={b} field="lineItems" />
              </CardTitle>
              <CardDescription>As printed on the bill. Credits are shown as negative amounts.</CardDescription>
            </CardHeader>
            <CardContent>
              {b.lineItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">No charges entered.</p>
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">Charges on this bill</caption>
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th scope="col" className="py-2 font-medium">Charge</th>
                      <th scope="col" className="py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.lineItems.map((li) => (
                      <tr key={li.id} className="border-b last:border-0">
                        <td className="py-2">
                          {li.label}
                          <span className="block text-xs text-muted-foreground">{LINE_ITEM_TYPE_LABELS[li.type]}</span>
                        </td>
                        <td className="numeric py-2 text-right">{formatRupees(li.amountPaisa)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-semibold">
                      <th scope="row" className="py-2 text-left">Total of charges</th>
                      <td className="numeric py-2 text-right">{formatRupees(lineTotal)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Document</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {b.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No file attached.</p>
              ) : (
                b.documents.map((d) =>
                  d.mimeType.startsWith("image/") ? (
                    <a key={d.id} href={`/api/files/${d.id}`} target="_blank" rel="noopener noreferrer" className="block">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated file */}
                      <img src={`/api/files/${d.id}`} alt="Bill image" className="w-full rounded-lg border" />
                    </a>
                  ) : (
                    <Button key={d.id} asChild variant="outline" className="w-full">
                      <a href={`/api/files/${d.id}`} target="_blank" rel="noopener noreferrer">
                        <FileText data-icon="inline-start" /> Open PDF
                      </a>
                    </Button>
                  ),
                )
              )}
              {b.extraction ? (
                <div className="space-y-2 border-t pt-3 text-xs text-muted-foreground">
                  <p>
                    Read with {b.extraction.engine === "pdf_text" ? "the PDF's text" : "on-device text recognition"} ({b.extraction.pageCount}{" "}
                    page{b.extraction.pageCount > 1 ? "s" : ""}).
                    {b.extraction.parserTestedOnRealSample ? "" : " This bill layout is not yet verified against real bills."}
                  </p>
                  {b.extraction.referenceCheck === "match" ? (
                    <p className="flex items-center gap-1.5">
                      <ShieldCheck className="size-3.5" aria-hidden="true" /> Reference number matched this connection.
                    </p>
                  ) : b.extraction.referenceCheck === "mismatch" ? (
                    <p className="flex items-center gap-1.5 text-warning">
                      <ShieldAlert className="size-3.5" aria-hidden="true" /> The reference number read from the document did not match this connection.
                    </p>
                  ) : null}
                  <p>The document&apos;s text was not stored.</p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function BillPage({ params }: PageProps<"/bills/[id]">) {
  return (
    <div className="space-y-6">
      <Link href="/bills" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Bills
      </Link>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Bill params={params} />
      </Suspense>
    </div>
  );
}
