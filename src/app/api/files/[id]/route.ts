import type { NextRequest } from "next/server";

import { getServices } from "@/services";

/**
 * GET /api/files/<documentId> — serves an uploaded file to its owner only.
 * Another user's file, a missing file and a malformed id all look the same
 * (404). The content type comes from our own record (decided from the file
 * signature at upload), never from the uploader. Responses are private and
 * never cached; images are additionally sandboxed.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const services = getServices();
  const user = await services.auth.getSessionUser();
  const notFound = () =>
    new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
  if (!user) return notFound();

  const result = await services.documents.read(user.id, id);
  if (!result.ok) return notFound();
  const { document, bytes } = result.value;
  const isPdf = document.mimeType === "application/pdf";
  const download = request.nextUrl.searchParams.get("download") === "1";
  const filename = `${document.kind === "bill" ? "bill" : "meter-photo"}.${document.storagePath.split(".").pop()}`;

  const headers: Record<string, string> = {
    "Content-Type": document.mimeType,
    "Content-Length": String(bytes.byteLength),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
  };
  // Chrome refuses to show PDFs in a sandboxed document, so the sandbox is
  // applied to images only; PDFs keep nosniff and an exact content type.
  if (!isPdf) headers["Content-Security-Policy"] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";

  return new Response(Buffer.from(bytes), { status: 200, headers });
}
