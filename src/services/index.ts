import "server-only";

import { getServerEnv } from "@/config/env";
import { getFileStorage, getRepositories, isMockAdapter } from "@/data";
import { PRIMARY_DEMO_ACCOUNT } from "@/data/mock/demo-accounts";
import { getReferenceNumberProtector } from "@/lib/security/protector";

import { createAlertService } from "./alert-service";
import { createAuthService } from "./auth-service";
import { createBillService } from "./bill-service";
import { createBudgetService } from "./budget-service";
import { createConnectionService } from "./connection-service";
import { createDashboardService } from "./dashboard-service";
import { createDocumentService } from "./document-service";
import { createEstimateService } from "./estimate-service";
import { createInvestigatorService } from "./investigator-service";
import { createProfileService } from "./profile-service";
import { createReadingService } from "./reading-service";
import { createSimulatorService } from "./simulator-service";
import { createUsageService } from "./usage-service";

/**
 * Service composition root. Server components and server actions call
 * getServices(); services talk to repositories, never to storage directly.
 */
function buildServices() {
  const repos = getRepositories();
  const protector = getReferenceNumberProtector();
  const documents = createDocumentService({ repos, files: getFileStorage() });
  const connections = createConnectionService({ repos, protector, documents });
  const usage = createUsageService({ repos, missingReadingThresholdDays: getServerEnv().missingReadingThresholdDays });
  const estimates = createEstimateService({ repos });
  return {
    auth: createAuthService({
      repos,
      demoAccount: isMockAdapter()
        ? { email: PRIMARY_DEMO_ACCOUNT.email, password: PRIMARY_DEMO_ACCOUNT.password }
        : null,
    }),
    profiles: createProfileService({ repos }),
    connections,
    documents,
    readings: createReadingService({ repos }),
    estimates,
    budgets: createBudgetService({ repos, estimates }),
    bills: createBillService({ repos, protector, documents }),
    usage,
    investigator: createInvestigatorService({ repos }),
    simulator: createSimulatorService({ repos, estimates }),
    alerts: createAlertService({ repos }),
    dashboard: createDashboardService({ repos, connections, usage }),
  };
}

export type Services = ReturnType<typeof buildServices>;

let services: Services | null = null;

export function getServices(): Services {
  services ??= buildServices();
  return services;
}
