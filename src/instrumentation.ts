/**
 * Runs once when a Next.js server instance starts, and must finish before the
 * server handles requests. BijliWise uses it to validate configuration and
 * secrets up front (see src/server/register-node.ts). Node.js-only code is
 * imported only for the Node.js runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNodeServer } = await import("./server/register-node");
    await registerNodeServer();
  }
}
