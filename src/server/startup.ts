import "server-only";

import { getServerEnv } from "@/config/env";
import { initializeDataLayer } from "@/data";

/**
 * Everything that must be valid before the server handles a request.
 * Called once from src/instrumentation.ts; throws on any problem.
 */
export async function prepareServer(): Promise<void> {
  const env = getServerEnv();

  if (env.mockAdapterInProduction) {
    console.warn(
      "[bijliwise] WARNING: the MOCK adapter is running with NODE_ENV=production because " +
        "ALLOW_MOCK_ADAPTER_IN_PRODUCTION=true. This is only for testing a production build locally. " +
        "Never set it on a deployment: demo sign-in is enabled and data lives in a local file.",
    );
  }

  // Loads (or seeds) the mock database now, so an unreadable or corrupt file
  // stops startup instead of failing on the first request.
  await initializeDataLayer();

  // Removes uploads abandoned for a day and files without a record. Runs only
  // here, before requests are served, so it never races an upload in progress.
  const { getServices } = await import("@/services");
  const swept = await getServices().documents.sweep();
  if (swept.abandoned || swept.orphans) {
    console.info(`[bijliwise] Removed ${swept.abandoned} abandoned upload(s) and ${swept.orphans} orphaned file(s).`);
  }
}
