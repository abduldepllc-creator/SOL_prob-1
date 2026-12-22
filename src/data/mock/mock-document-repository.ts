import type { DocumentRepository } from "@/data/repositories";
import { isStoragePath } from "@/domain/files/types";
import { err, ok } from "@/types/result";

import type { MockContext } from "./mock-context";

const DOCUMENT_NOT_FOUND = "File not found.";

export function createMockDocumentRepository(ctx: MockContext): DocumentRepository {
  const { db, write, now } = ctx;

  return {
    async create(userId, data) {
      // Mirrors documents_storage_path_format / _owner and the kind constraints.
      if (!isStoragePath(data.storagePath) || data.storagePath.split("/")[0] !== userId) {
        return err("VALIDATION", "Invalid storage path.");
      }
      if (data.kind === "meter_photo" && data.fileKind === "pdf") return err("VALIDATION", "A meter photo must be an image.");
      return write((s) => {
        if (!s.connections.some((c) => c.id === data.connectionId && c.userId === userId)) {
          return err("NOT_FOUND", "Connection not found.");
        }
        if (s.documents.some((d) => d.id === data.id || d.storagePath === data.storagePath)) {
          return err("CONFLICT", "Document already exists.");
        }
        const record = { ...data, userId, billId: null, readingId: null, createdAt: now() };
        s.documents.push(record);
        return ok(record);
      });
    },
    async getById(userId, id) {
      const document = await db.read((s) => s.documents.find((d) => d.id === id && d.userId === userId));
      return document ? ok(document) : err("NOT_FOUND", DOCUMENT_NOT_FOUND);
    },
    async list(userId, filter) {
      return db.read((s) =>
        s.documents.filter(
          (d) =>
            d.userId === userId &&
            (!filter.billId || d.billId === filter.billId) &&
            (!filter.readingId || d.readingId === filter.readingId) &&
            (!filter.connectionId || d.connectionId === filter.connectionId),
        ),
      );
    },
    async deleteUnattached(userId, id) {
      return write((s) => {
        const index = s.documents.findIndex((d) => d.id === id && d.userId === userId);
        if (index === -1) return err("NOT_FOUND", DOCUMENT_NOT_FOUND);
        const [document] = s.documents.splice(index, 1);
        if (document.billId || document.readingId) {
          return err("CONFLICT", "This file belongs to a saved record and is removed together with it.");
        }
        return ok(document);
      });
    },
    async purgeUnattachedBefore(cutoff) {
      const result = await write((s) => {
        const purged = s.documents.filter((d) => !d.billId && !d.readingId && d.createdAt < cutoff);
        if (purged.length === 0) return ok([]);
        s.documents = s.documents.filter((d) => !purged.includes(d));
        return ok(purged);
      });
      return result.ok ? result.value : [];
    },
    async listAllStoragePaths() {
      return db.read((s) => s.documents.map((d) => d.storagePath));
    },
  };
}
