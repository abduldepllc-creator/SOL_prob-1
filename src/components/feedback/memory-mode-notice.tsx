import { DatabaseZap } from "lucide-react";
import { connection } from "next/server";

import { getPersistenceMode } from "@/data";

/**
 * Shown on every app page while the mock database runs in memory
 * (MOCK_DB_PERSISTENCE=memory): everything entered is lost on restart.
 * Rendered at request time so it reflects the running server's configuration.
 */
export async function MemoryModeNotice() {
  await connection();
  if (getPersistenceMode() !== "memory") return null;
  return (
    <div
      role="status"
      className="mb-6 flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm"
    >
      <DatabaseZap className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <p className="text-pretty text-foreground/80">
        <strong className="font-semibold text-warning">Temporary data.</strong> The local demo database is running in
        memory, so readings, bills and uploads you add are lost when the server restarts.
      </p>
    </div>
  );
}
