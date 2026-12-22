import type { DocumentRecord, NewDocumentRecord } from "@/domain/files/types";
import type { Result } from "@/types/result";

/** Metadata of uploaded files. Bytes are kept in FileStorage under storagePath. */
export interface DocumentRepository {
  /** Records a new, unattached upload on one of the user's connections. */
  create(userId: string, data: NewDocumentRecord): Promise<Result<DocumentRecord>>;
  getById(userId: string, id: string): Promise<Result<DocumentRecord>>;
  list(userId: string, filter: { billId?: string; readingId?: string; connectionId?: string }): Promise<DocumentRecord[]>;
  /** Deletes an unattached upload of the user (attached files go with their bill/reading/connection). */
  deleteUnattached(userId: string, id: string): Promise<Result<DocumentRecord>>;
  /** Maintenance (all users): unattached uploads created before `cutoff` are deleted and returned. */
  purgeUnattachedBefore(cutoff: string): Promise<DocumentRecord[]>;
  /** Maintenance (all users): every storage path that has a document row. */
  listAllStoragePaths(): Promise<string[]>;
}
