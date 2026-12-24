import type { TariffData } from "@/domain/tariffs/types";

/**
 * SQL for the approved tariff rows (migration 20261226000200). Generated from
 * src/data/reference/approved-tariffs.ts so the database and the mock adapter
 * hold exactly the same rows; tests/unit/data/approved-tariffs-migration.test.ts
 * checks the committed migration against this output.
 *
 * Rows are inserted as draft, their child rows added, then approved: approved
 * rows (and the rows of an approved parent) are frozen by migration 0015.
 */
const q = (v: string | null) => (v === null ? "null" : `'${v.replaceAll("'", "''")}'`);
const num = (v: string | null) => (v === null ? "null" : v);
const month = (m: string) => `'${m}-01'`;
const arr = (values: string[]) => `'{${values.join(",")}}'::public.tariff_adjustment_exemption[]`;
const list = (rows: string[]) => rows.map((r) => `  (${r})`).join(",\n");

export function approvedTariffSql(data: TariffData): string {
  if (data.synthetic) throw new Error("Synthetic data never goes into a migration.");
  const versions = data.versions.filter((v) => v.status === "approved");
  const adjustments = data.adjustments.filter((a) => a.status === "approved");
  const taxRules = data.taxRules.filter((t) => t.status === "approved");
  const approval = (r: { approvedAt: string | null; approvedBy: string | null }) => `status = 'approved', approved_at = ${q(r.approvedAt)}, approved_by = ${q(r.approvedBy)}`;
  const ids = (rows: { id: string }[]) => rows.map((r) => q(r.id)).join(", ");
  const sameApproval = (rows: { approvedAt: string | null; approvedBy: string | null }[]) => {
    const keys = new Set(rows.map((r) => `${r.approvedAt}|${r.approvedBy}`));
    if (keys.size !== 1) throw new Error("All rows of one migration must share one approval record.");
    return rows[0];
  };
  const out: string[] = [];

  out.push("-- Sources");
  out.push(
    "insert into public.tariff_sources (id, title, url, issuer, notification_number, notification_date, checked_on) values\n" +
      list(data.sources.map((s) => [q(s.id), q(s.title), q(s.url), q(s.issuer), q(s.notificationNumber), q(s.notificationDate), q(s.checkedOn)].join(", "))) +
      ";",
  );

  out.push("-- Versions (draft first; approved below, after their charges)");
  out.push(
    "insert into public.tariff_versions (id, code, provider_id, tariff_category_id, source_id, effective_from, effective_to, effective_from_basis,\n" +
      "  effective_from_uncertain_until, minimum_charge_single_phase, minimum_charge_three_phase, notes) values\n" +
      list(
        versions.map((v) =>
          [
            q(v.id),
            q(v.code),
            q(v.providerId),
            q(v.tariffCategoryId),
            q(v.sourceId),
            q(v.effectiveFrom),
            q(v.effectiveTo),
            q(v.effectiveFromBasis),
            q(v.effectiveFromUncertainUntil),
            num(v.minimumChargeSinglePhase),
            num(v.minimumChargeThreePhase),
            q(v.notes),
          ].join(", "),
        ),
      ) +
      ";",
  );

  out.push("-- Charges (slabs)");
  out.push(
    "insert into public.tariff_charges (id, version_id, rate_class, register, slab_method, from_units, to_units, energy_rate,\n" +
      "  fixed_charge, fixed_charge_basis, billing_demand_share, source_page) values\n" +
      list(
        versions.flatMap((v) =>
          v.charges.map((c) =>
            [
              q(c.id),
              q(v.id),
              q(c.rateClass),
              q(c.register),
              q(c.slabMethod),
              c.fromUnits,
              num(c.toUnits),
              c.energyRate,
              num(c.fixedCharge),
              q(c.fixedChargeBasis),
              num(c.billingDemandShare),
              q(c.sourcePage),
            ].join(", "),
          ),
        ),
      ) +
      ";",
  );
  out.push(`update public.tariff_versions set ${approval(sameApproval(versions))}\n  where id in (${ids(versions)});`);

  out.push("-- Adjustments");
  out.push(
    "insert into public.tariff_adjustments (id, code, kind, source_id, rate, billing_month_from, billing_month_to, exemptions,\n" +
      "  unconfirmed_exemptions, notes) values\n" +
      list(
        adjustments.map((a) =>
          [q(a.id), q(a.code), q(a.kind), q(a.sourceId), a.rate, month(a.billingMonthFrom), month(a.billingMonthTo), arr(a.exemptions), arr(a.unconfirmedExemptions), q(a.notes)].join(
            ", ",
          ),
        ),
      ) +
      ";",
  );
  out.push(
    "insert into public.tariff_adjustment_providers (adjustment_id, provider_id) values\n" +
      list(adjustments.flatMap((a) => a.providerIds.map((p) => `${q(a.id)}, ${q(p)}`))) +
      ";",
  );
  out.push(`update public.tariff_adjustments set ${approval(sameApproval(adjustments))}\n  where id in (${ids(adjustments)});`);

  out.push("-- Taxes (sales tax line; income tax note only)");
  out.push(
    "insert into public.tax_rules (id, code, name, treatment, rate_percent, note_threshold, source_id, effective_from, effective_to, notes) values\n" +
      list(
        taxRules.map((t) =>
          [q(t.id), q(t.code), q(t.name), q(t.treatment), num(t.ratePercent), num(t.noteThreshold), q(t.sourceId), q(t.effectiveFrom), q(t.effectiveTo), q(t.notes)].join(", "),
        ),
      ) +
      ";",
  );
  const exclusions = taxRules.flatMap((t) => t.excludedProviders.map((e) => `${q(t.id)}, ${q(e.providerId)}, ${q(e.reason)}`));
  if (exclusions.length) out.push("insert into public.tax_rule_provider_exclusions (tax_rule_id, provider_id, reason) values\n" + list(exclusions) + ";");
  out.push(`update public.tax_rules set ${approval(sameApproval(taxRules))}\n  where id in (${ids(taxRules)});`);

  return out.join("\n\n") + "\n";
}

/** The line after which the generated SQL starts in the migration file. */
export const GENERATED_MARKER = "-- >>> generated from src/data/reference/approved-tariffs.ts (do not edit by hand) >>>";
