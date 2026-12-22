/**
 * Byte storage for uploaded files, keyed by "<userId>/<documentId>.<ext>".
 * Ownership is checked BEFORE calling it (documents repository + route); the
 * storage itself is private and has no notion of users. Phase 5 maps it to the
 * private Supabase Storage bucket "bijliwise-documents".
 */
export interface FileStorage {
  put(path: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null when the file does not exist. */
  get(path: string): Promise<Uint8Array | null>;
  /** Deleting a missing file is not an error. */
  delete(path: string): Promise<void>;
  /** Every stored path (maintenance: orphan sweep). */
  list(): Promise<string[]>;
}

export class FileStorageError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "FileStorageError";
  }
}
