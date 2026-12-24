import { APPROVED_TARIFF_DATA } from "@/data/reference/approved-tariffs";
import type { TariffData } from "@/domain/tariffs/types";

import { syntheticTariffData } from "./synthetic-tariffs";

/**
 * Which tariff rows the mock adapter serves, chosen with MOCK_TARIFF_DATA:
 *   - "approved" (default): the owner-approved real rows (approved-tariffs.ts),
 *     the same rows migration 20261226000200 loads into the database.
 *   - "synthetic": the made-up test rates (synthetic-tariffs.ts). The UI then
 *     shows the "SYNTHETIC — not real rates" banner. Unit tests use this mode
 *     (vitest.config.ts) so their expected figures do not depend on real rates.
 * Any other value is refused at startup.
 */
export type MockTariffMode = "approved" | "synthetic";

export function mockTariffMode(value = process.env.MOCK_TARIFF_DATA): MockTariffMode {
  const mode = value?.trim() || "approved";
  if (mode !== "approved" && mode !== "synthetic") {
    throw new Error(`MOCK_TARIFF_DATA must be "approved" or "synthetic" (got "${mode}").`);
  }
  return mode;
}

export function mockTariffData(mode: MockTariffMode = mockTariffMode()): TariffData {
  if (mode === "synthetic" || APPROVED_TARIFF_DATA === null) return syntheticTariffData();
  return structuredClone(APPROVED_TARIFF_DATA);
}
