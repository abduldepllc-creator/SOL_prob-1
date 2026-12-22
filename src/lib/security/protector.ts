import "server-only";

import { getServerEnv } from "@/config/env";

import {
  createReferenceNumberProtector,
  type ReferenceNumberProtector,
} from "./reference-number-protector";

let protector: ReferenceNumberProtector | null = null;

/** Process-wide protector configured from the server environment. */
export function getReferenceNumberProtector(): ReferenceNumberProtector {
  if (!protector) {
    const env = getServerEnv();
    protector = createReferenceNumberProtector({
      encryptionKey: env.referenceEncryptionKey,
      hashKey: env.referenceHashKey,
    });
  }
  return protector;
}
