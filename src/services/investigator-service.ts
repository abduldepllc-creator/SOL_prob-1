import type { Repositories } from "@/data/repositories";
import { investigate, type Investigation } from "@/domain/investigator/investigate";
import type { MonthKey } from "@/domain/shared/time";
import { approvedOnly } from "@/domain/tariffs/types";
import { err, ok, type Result } from "@/types/result";

/**
 * Bill investigator (Phase 4A). Every call checks the signed-in user: another
 * user's connection or bill is "not found". Works on stored data only, through
 * the repositories, so it runs the same on the mock and on Supabase. No rates
 * are used to price anything; approved tariff rows only feed the neutral
 * "slab changed" / "tariff changed" notes, and are skipped (not refused) when
 * synthetic data would be shown in production.
 */
export interface InvestigatorServiceDependencies {
  repos: Pick<Repositories, "connections" | "bills" | "meters" | "readings" | "tariffs">;
  /** Defaults to process.env.NODE_ENV === "production". */
  isProduction?: () => boolean;
}

export interface InvestigatorView {
  connections: { id: string; nickname: string }[];
  connection: { id: string; nickname: string } | null;
  /** The connection's bills, newest first, for choosing one. */
  bills: { id: string; billingMonth: MonthKey }[];
  /** Null when the connection has no bills (or the user has no connections). */
  investigation: Investigation | null;
  /** True when the tariff notes use synthetic test rows (mock adapter). */
  synthetic: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createInvestigatorService({ repos, isProduction = () => process.env.NODE_ENV === "production" }: InvestigatorServiceDependencies) {
  return {
    /** The chosen bill (default: the newest) of the chosen connection (default: the first). */
    async view(userId: string, request: { connectionId?: string; billId?: string } = {}): Promise<Result<InvestigatorView>> {
      const all = await repos.connections.listByUser(userId);
      const connections = all.map((c) => ({ id: c.id, nickname: c.nickname }));
      if (request.connectionId !== undefined && !UUID.test(request.connectionId)) return err("NOT_FOUND", "Connection not found.");
      if (request.billId !== undefined && !UUID.test(request.billId)) return err("NOT_FOUND", "Bill not found.");
      const connection = request.connectionId ? all.find((c) => c.id === request.connectionId) : all[0];
      if (request.connectionId && !connection) return err("NOT_FOUND", "Connection not found.");
      if (!connection) return ok({ connections, connection: null, bills: [], investigation: null, synthetic: false });

      const bills = await repos.bills.list(userId, { connectionId: connection.id });
      const sorted = [...bills].sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
      const chosen = request.billId ? sorted.find((b) => b.id === request.billId) : sorted[0];
      if (request.billId && !chosen) return err("NOT_FOUND", "Bill not found.");
      const base = {
        connections,
        connection: { id: connection.id, nickname: connection.nickname },
        bills: sorted.map((b) => ({ id: b.id, billingMonth: b.billingMonth })),
      };
      if (!chosen) return ok({ ...base, investigation: null, synthetic: false });

      const [meters, readings, tariffs] = await Promise.all([
        repos.meters.listByConnection(userId, connection.id),
        repos.readings.listByConnection(userId, connection.id),
        repos.tariffs.loadForProvider(connection.providerId),
      ]);
      const useTariffs = !(tariffs.synthetic && isProduction());
      const investigation = investigate({
        billId: chosen.id,
        bills: sorted,
        meters,
        readings,
        residentialStatus: connection.residentialStatus,
        tariff: useTariffs ? { data: approvedOnly(tariffs), providerId: connection.providerId, connectionCategoryId: connection.tariffCategoryId } : null,
      });
      return ok({ ...base, investigation, synthetic: useTariffs && tariffs.synthetic });
    },
  };
}

export type InvestigatorService = ReturnType<typeof createInvestigatorService>;
