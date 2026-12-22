import type { MeterRecord } from "@/domain/connections/types";
import type {
  MeterReadingRecord,
  MeterReplacementInput,
  MeterSettingCorrectionRecord,
  NewMeterReadingRecord,
  NewMeterSettingCorrection,
} from "@/domain/readings/types";
import type { Result } from "@/types/result";

/**
 * Meter readings are append-only. There is no update or delete: a correction
 * is a new reading that supersedes the old one, and readings disappear only
 * with their connection or account. The adapter enforces the same structural
 * rules as the database (see supabase/migrations/…0700): the meter belongs to
 * the connection and user, values match the meter's registers, no future or
 * duplicate times, a reading is superseded at most once.
 */
export interface ReadingRepository {
  /** Every reading of one of the user's connections (all meters, superseded ones included), oldest first. */
  listByConnection(userId: string, connectionId: string): Promise<MeterReadingRecord[]>;
  listByUser(userId: string): Promise<MeterReadingRecord[]>;
  getById(userId: string, id: string): Promise<Result<MeterReadingRecord>>;
  /** Adds a reading; `photoDocumentId` attaches an uploaded photo in the same transaction. */
  create(userId: string, reading: NewMeterReadingRecord, photoDocumentId?: string | null): Promise<Result<MeterReadingRecord>>;
  /** Closes the old meter with a final reading and starts the new one with an opening reading — all or nothing. */
  replaceMeter(userId: string, input: MeterReplacementInput): Promise<Result<{ meter: MeterRecord; closing: MeterReadingRecord; opening: MeterReadingRecord }>>;
  /** Records a correction of a locked meter setting and applies it — all or nothing. */
  correctMeterSetting(userId: string, correction: NewMeterSettingCorrection): Promise<Result<MeterSettingCorrectionRecord>>;
  listSettingCorrections(userId: string, connectionId: string): Promise<MeterSettingCorrectionRecord[]>;
}
