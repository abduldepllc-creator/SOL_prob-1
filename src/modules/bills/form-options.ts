import "server-only";

import type { ConnectionView } from "@/services/connection-service";

import type { NewBillConnection } from "./components/new-bill-flow";

/** Connection data the bill forms need (no reference numbers). */
export function billFormConnections(connections: ConnectionView[]): NewBillConnection[] {
  return connections.map((c) => ({
    id: c.id,
    nickname: c.nickname,
    meterRegisters: c.meter?.registers ?? ["total"],
    tariffCategoryId: c.tariffCategory?.id ?? null,
    providerCode: c.provider?.code ?? null,
  }));
}
