import "server-only";

import { getRepositories, isMockAdapter } from "@/data";
import { PRIMARY_DEMO_ACCOUNT } from "@/data/mock/demo-accounts";
import { getReferenceNumberProtector } from "@/lib/security/protector";

import { createAuthService } from "./auth-service";
import { createConnectionService } from "./connection-service";
import { createDashboardService } from "./dashboard-service";
import { createProfileService } from "./profile-service";

/**
 * Service composition root. Server components and server actions call
 * getServices(); services talk to repositories, never to storage directly.
 */
function buildServices() {
  const repos = getRepositories();
  const connections = createConnectionService({ repos, protector: getReferenceNumberProtector() });
  return {
    auth: createAuthService({
      repos,
      demoAccount: isMockAdapter()
        ? { email: PRIMARY_DEMO_ACCOUNT.email, password: PRIMARY_DEMO_ACCOUNT.password }
        : null,
    }),
    profiles: createProfileService({ repos }),
    connections,
    dashboard: createDashboardService({ repos, connections }),
  };
}

export type Services = ReturnType<typeof buildServices>;

let services: Services | null = null;

export function getServices(): Services {
  services ??= buildServices();
  return services;
}
