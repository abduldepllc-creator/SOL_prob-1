import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { APPROVAL, APPROVED_TARIFF_DATA } from "@/data/reference/approved-tariffs";
import { PROVIDERS } from "@/data/reference/providers";

import { approvedTariffSql, GENERATED_MARKER } from "../../support/approved-tariff-sql";

/**
 * Migration 20261226000200 must hold exactly the rows of approved-tariffs.ts.
 * To (re)write an UNCOMMITTED migration after changing the rows, run this file
 * with WRITE_APPROVED_TARIFF_MIGRATION=1. Once committed, the migration is
 * frozen (reference-seed-sync.test.ts): a change then needs a new migration.
 */
const FILE = fileURLToPath(new URL("../../../supabase/migrations/20261226000200_approved_tariffs_2026.sql", import.meta.url));

const HEADER = `-- =============================================================================
-- BijliWise · Migration 0019 · Approved residential tariffs, CY2026 (real rates)
-- =============================================================================
-- Approval: "${APPROVAL.approvedBy}", ${APPROVAL.approvedAt.slice(0, 10)}.
-- The owner approved: V1 and V2 residential rows (docs/tariff-review-2026.md
-- §3a-§3d), FFCA Rs 2.86 (billed Dec 2026 - Feb 2027), QTA Rs 1.1948 (Dec 2026 -
-- Feb 2027) and Rs 0.5194 (Sep - Nov 2026), sales tax 18% and the income tax
-- note. Each row was loaded only where the agent read an official document
-- and the value matched exactly (review doc §0e, page by page).
--
-- NOT loaded: V1 time-of-use rates for the 11 XWDISCOs and the minimum monthly
-- charges (unreadable in every official copy); V3 (Annex-B-1, still draft);
-- DSS, electricity duty, PTV fee and further tax (not approved).
--
-- Rows are inserted as draft and then approved, because approved rows and the
-- rows of an approved parent are frozen (migration 0015).
`;

describe("approved tariffs migration", () => {
  const data = APPROVED_TARIFF_DATA!;

  it("matches src/data/reference/approved-tariffs.ts exactly", () => {
    const expected = `${HEADER}\n${GENERATED_MARKER}\n\n${approvedTariffSql(data)}`;
    if (process.env.WRITE_APPROVED_TARIFF_MIGRATION === "1") writeFileSync(FILE, expected);
    expect(readFileSync(FILE, "utf8").replaceAll("\r\n", "\n")).toBe(expected);
  });

  it("holds two approved versions (V1, V2) for each of the 12 providers, and no draft rows", () => {
    expect(data.synthetic).toBe(false);
    for (const p of PROVIDERS) {
      expect(data.versions.filter((v) => v.providerId === p.id).map((v) => v.code)).toEqual(["CY2026-V1", "CY2026-V2"]);
    }
    expect([...data.versions, ...data.adjustments, ...data.taxRules].every((r) => r.status === "approved" && r.approvedBy === APPROVAL.approvedBy)).toBe(true);
    expect(data.versions.some((v) => v.code.includes("V3"))).toBe(false);
  });

  it("leaves out what could not be read: V1 time of use for the XWDISCOs and every minimum charge", () => {
    for (const v of data.versions) {
      const tou = v.charges.filter((c) => c.rateClass === "time_of_use");
      const ke = v.providerId === "b1000000-0000-4000-8000-000000000002";
      expect(tou.length).toBe(v.code === "CY2026-V1" && !ke ? 0 : 2);
      expect(v.minimumChargeSinglePhase).toBeNull();
      expect(v.minimumChargeThreePhase).toBeNull();
    }
  });

  it("cites an official source with notification details for every row", () => {
    const sources = new Map(data.sources.map((s) => [s.id, s]));
    const cited = [...data.versions.map((v) => v.sourceId), ...data.adjustments.map((a) => a.sourceId), ...data.taxRules.map((t) => t.sourceId!)];
    for (const id of cited) {
      const s = sources.get(id)!;
      expect(s.url).toMatch(/^https:\/\/(nepra\.org\.pk|download1\.fbr\.gov\.pk)\//);
      expect(s.checkedOn).toBe("2026-12-24");
      if (s.issuer !== "Federal Board of Revenue") expect(s.notificationNumber && s.notificationDate).toBeTruthy();
    }
  });
});
