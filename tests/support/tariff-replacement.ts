import type { TariffCharge, TariffData, TariffSource, TariffVersion } from "@/domain/tariffs/types";

/**
 * The replacement procedure of migration 0018 (docs/tariff-update.md), applied
 * to in-memory tariff data for tests. Approved rows stay frozen: the old
 * version only changes status (approved -> withdrawn); a shortened copy of it
 * covers the days before the new version, and both new rows name it.
 */
export function replaceVersion(
  data: TariffData,
  r: {
    providerId: string;
    oldCode: string;
    newCode: string;
    effectiveFrom: string;
    source: TariffSource;
    rates: (charge: TariffCharge) => string;
    approvedAt: string;
  },
): { data: TariffData; withdrawn: TariffVersion } {
  const next = structuredClone(data);
  const old = next.versions.find((v) => v.providerId === r.providerId && v.code === r.oldCode && v.status === "approved");
  if (!old) throw new Error(`No approved ${r.oldCode} for ${r.providerId}`);
  if (!(old.effectiveFrom < r.effectiveFrom && (old.effectiveTo === null || r.effectiveFrom < old.effectiveTo))) {
    throw new Error("The new version must start inside the old one.");
  }
  const approval = { status: "approved" as const, approvedAt: r.approvedAt, approvedBy: "owner (test)", notes: null };
  const replaces = { replacesVersionId: old.id, replacesVersionCode: old.code };
  const head: TariffVersion = {
    ...structuredClone(old),
    ...approval,
    ...replaces,
    id: `${old.id.slice(0, -4)}aaa1`,
    code: `${old.code}.1`,
    effectiveTo: r.effectiveFrom,
    charges: old.charges.map((c, i) => ({ ...c, id: `${c.id.slice(0, -4)}a${String(i).padStart(3, "0")}` })),
  };
  const fresh: TariffVersion = {
    ...structuredClone(old),
    ...approval,
    ...replaces,
    id: `${old.id.slice(0, -4)}bbb1`,
    code: r.newCode,
    sourceId: r.source.id,
    effectiveFrom: r.effectiveFrom,
    effectiveFromBasis: "stated",
    effectiveFromUncertainUntil: null,
    charges: old.charges.map((c, i) => ({ ...c, id: `${c.id.slice(0, -4)}b${String(i).padStart(3, "0")}`, energyRate: r.rates(c) })),
  };
  old.status = "withdrawn";
  next.versions.push(head, fresh);
  next.sources.push(r.source);
  return { data: next, withdrawn: old };
}
