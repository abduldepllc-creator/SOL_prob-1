import type { Repositories } from "@/data/repositories";
import type { FileStorage } from "@/data/storage/file-storage";
import {
  BILL_DOCUMENT_KINDS,
  detectFileKind,
  EXTENSIONS,
  IMAGE_KINDS,
  MAX_UPLOAD_BYTES,
  MIME_TYPES,
} from "@/domain/files/signature";
import { MetadataStripError, stripImageMetadata } from "@/domain/files/strip-metadata";
import { UNATTACHED_DOCUMENT_TTL_MS, type DocumentKind, type DocumentRecord } from "@/domain/files/types";
import { err, ok, type Result } from "@/types/result";

export interface UploadedDocumentView {
  id: string;
  kind: DocumentKind;
  mimeType: string;
  byteSize: number;
}

export interface DocumentServiceDependencies {
  repos: Pick<Repositories, "documents" | "connections">;
  files: FileStorage;
  newId?: () => string;
  now?: () => Date;
  logger?: Pick<Console, "error" | "warn">;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOT_FOUND = "File not found.";

/**
 * Uploads are checked on the server: size, the REAL file type from its first
 * bytes (the declared name and type are ignored), and photos are stripped of
 * location and other metadata before anything is stored. Stored files get a
 * random name in the owner's folder. Files are only ever read back through
 * `read`, which checks ownership.
 */
export function createDocumentService(deps: DocumentServiceDependencies) {
  const { repos, files } = deps;
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? console;

  /** Best-effort file removal after the database change is committed; orphans are swept later. */
  async function removeFiles(documents: readonly Pick<DocumentRecord, "storagePath">[]): Promise<void> {
    for (const document of documents) {
      try {
        await files.delete(document.storagePath);
      } catch {
        logger.warn("[bijliwise] A file could not be deleted now; it will be removed by the next cleanup.");
      }
    }
  }

  return {
    removeFiles,

    async upload(
      userId: string,
      input: { purpose: DocumentKind; connectionId: string; bytes: Uint8Array },
    ): Promise<Result<UploadedDocumentView>> {
      if (!UUID.test(input.connectionId)) return err("NOT_FOUND", "Connection not found.");
      if (input.bytes.byteLength === 0) return err("VALIDATION", "The file is empty.");
      if (input.bytes.byteLength > MAX_UPLOAD_BYTES) return err("VALIDATION", "The file is larger than 10 MB.");

      const connection = await repos.connections.getById(userId, input.connectionId);
      if (!connection.ok) return connection;

      const kind = detectFileKind(input.bytes);
      const allowed = input.purpose === "bill" ? BILL_DOCUMENT_KINDS : IMAGE_KINDS;
      if (!kind || !allowed.includes(kind)) {
        return err(
          "VALIDATION",
          input.purpose === "bill"
            ? "This file is not a JPG, PNG, WebP or PDF. (The file's content is checked, not its name.)"
            : "This file is not a JPG, PNG or WebP photo. (The file's content is checked, not its name.)",
        );
      }

      let bytes = input.bytes;
      if (kind !== "pdf") {
        try {
          bytes = stripImageMetadata(kind, input.bytes);
        } catch (error) {
          if (error instanceof MetadataStripError) {
            return err("VALIDATION", "This image could not be read. Please take or choose the photo again.");
          }
          throw error;
        }
      }

      const id = newId();
      const storagePath = `${userId}/${id}.${EXTENSIONS[kind]}`;
      try {
        await files.put(storagePath, bytes);
      } catch {
        logger.error("[bijliwise] Storing an uploaded file failed.");
        return err("UNAVAILABLE", "The file could not be saved. Please try again.");
      }
      const created = await repos.documents.create(userId, {
        id,
        connectionId: input.connectionId,
        kind: input.purpose,
        fileKind: kind,
        mimeType: MIME_TYPES[kind],
        byteSize: bytes.byteLength,
        storagePath,
      });
      if (!created.ok) {
        await removeFiles([{ storagePath }]);
        return created;
      }
      return ok({ id, kind: input.purpose, mimeType: MIME_TYPES[kind], byteSize: bytes.byteLength });
    },

    /** The file of one of the user's documents; another user's file is NOT_FOUND. */
    async read(userId: string, id: string): Promise<Result<{ document: DocumentRecord; bytes: Uint8Array }>> {
      if (!UUID.test(id)) return err("NOT_FOUND", NOT_FOUND);
      const document = await repos.documents.getById(userId, id);
      if (!document.ok) return document;
      const bytes = await files.get(document.value.storagePath);
      if (!bytes) return err("NOT_FOUND", NOT_FOUND);
      return ok({ document: document.value, bytes });
    },

    /** Removes an upload that was not (yet) saved with a bill or reading. */
    async discard(userId: string, id: string): Promise<Result<{ id: string }>> {
      if (!UUID.test(id)) return err("NOT_FOUND", NOT_FOUND);
      const removed = await repos.documents.deleteUnattached(userId, id);
      if (!removed.ok) return removed;
      await removeFiles([removed.value]);
      return ok({ id });
    },

    /**
     * Maintenance: deletes uploads abandoned for more than a day, and stored
     * files that no document row refers to (e.g. after a crash between
     * deleting a record and deleting its file).
     */
    async sweep(): Promise<{ abandoned: number; orphans: number }> {
      const cutoff = new Date(now().getTime() - UNATTACHED_DOCUMENT_TTL_MS).toISOString();
      const abandoned = await repos.documents.purgeUnattachedBefore(cutoff);
      await removeFiles(abandoned);
      const known = new Set(await repos.documents.listAllStoragePaths());
      const orphans = (await files.list()).filter((path) => !known.has(path));
      await removeFiles(orphans.map((storagePath) => ({ storagePath })));
      return { abandoned: abandoned.length, orphans: orphans.length };
    },
  };
}

export type DocumentService = ReturnType<typeof createDocumentService>;
