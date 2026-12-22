import "server-only";

import { getServerEnv } from "@/config/env";

import {
  createReferenceNumberProtector,
  type ReferenceNumberProtector,
} from "./reference-number-protector";

let protector: ReferenceNumberProtector | null = null;

/** Process-wide protector configured from the server environment's keyrings. */
export function getReferenceNumberProtector(): ReferenceNumberProtector {
  if (!protector) {
    const env = getServerEnv();
    protector = createReferenceNumberProtector({
      encryption: env.referenceEncryptionKeyring,
      hashing: env.referenceHashKeyring,
    });
  }
  return protector;
}
