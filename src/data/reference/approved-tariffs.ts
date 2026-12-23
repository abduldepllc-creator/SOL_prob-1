import type { TariffData } from "@/domain/tariffs/types";

/**
 * Mirror of the APPROVED real tariff rows, for the mock adapter and the
 * worked-example tests (tests/unit/domain/tariff-worked-examples.test.ts).
 *
 * Deliberately EMPTY: no real rate has been approved by the owner yet
 * (docs/tariff-review-2026.md). When rates are approved they are delivered by
 * a NEW migration and mirrored here in the same change; the worked examples
 * then run automatically.
 */
export const APPROVED_TARIFF_DATA: TariffData | null = null;
