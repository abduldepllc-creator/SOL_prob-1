/**
 * Node.js server startup. In production an invalid configuration exits the
 * process, so the app never serves requests with missing, weak or unsafe
 * settings. In development the error is thrown so it is visible in the
 * terminal and the error overlay.
 */
export async function registerNodeServer(): Promise<void> {
  // `next build` also loads instrumentation; runtime secrets are not needed to build.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { prepareServer } = await import("./startup");
  try {
    await prepareServer();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[bijliwise] Refusing to start.\n${message}`);
    if (process.env.NODE_ENV === "production") process.exit(1);
    throw error;
  }
}
