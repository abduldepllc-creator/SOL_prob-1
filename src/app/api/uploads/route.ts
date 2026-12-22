import { NextResponse, type NextRequest } from "next/server";

import { MAX_UPLOAD_BYTES } from "@/domain/files/signature";
import { DOCUMENT_KINDS, type DocumentKind } from "@/domain/files/types";
import { getServices } from "@/services";

/**
 * POST /api/uploads?purpose=bill|meter_photo&connectionId=<uuid>
 * Body: the raw file bytes (not multipart). A route handler, not a Server
 * Action, so the size limit is enforced while streaming.
 *
 * Checks, in order: same-origin request with the upload header (CSRF), a
 * signed-in user, the size (Content-Length and while reading), then the
 * service checks connection ownership and the real file signature and strips
 * photo metadata. The response never echoes file contents.
 */

const json = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

class TooLarge extends Error {}

async function readLimited(request: NextRequest, limit: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function POST(request: NextRequest) {
  // CSRF: browsers send Origin on POST; it must be this site. The custom
  // header cannot be sent cross-site without a CORS preflight (which we never allow).
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin || request.headers.get("x-bijliwise-upload") !== "1") {
    return json(403, { error: "This upload was not sent from BijliWise." });
  }

  const services = getServices();
  const user = await services.auth.getSessionUser();
  if (!user) return json(401, { error: "Please sign in again." });

  const purpose = request.nextUrl.searchParams.get("purpose") as DocumentKind | null;
  const connectionId = request.nextUrl.searchParams.get("connectionId") ?? "";
  if (!purpose || !DOCUMENT_KINDS.includes(purpose)) return json(400, { error: "Unknown upload type." });

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES) return json(413, { error: "The file is larger than 10 MB." });

  let bytes: Uint8Array;
  try {
    bytes = await readLimited(request, MAX_UPLOAD_BYTES);
  } catch (error) {
    if (error instanceof TooLarge) return json(413, { error: "The file is larger than 10 MB." });
    return json(400, { error: "The upload was interrupted. Please try again." });
  }

  const result = await services.documents.upload(user.id, { purpose, connectionId, bytes });
  if (!result.ok) {
    const status = result.error.code === "NOT_FOUND" ? 404 : result.error.code === "UNAVAILABLE" ? 503 : 422;
    return json(status, { error: result.error.message });
  }
  return json(201, { document: result.value });
}
