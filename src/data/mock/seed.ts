import type { ConnectionRecord } from "@/domain/connections/types";
import type { Profile } from "@/domain/profiles/types";
import type { ProtectedReferenceNumber } from "@/domain/connections/types";

import { DEMO_ACCOUNTS } from "./demo-accounts";
import { MOCK_DATA_NOTICE, MOCK_SCHEMA_VERSION, type MockDatabaseState } from "./mock-database";

export interface SeedDependencies {
  hashPassword(password: string): string;
  protectReferenceNumber(raw: string): ProtectedReferenceNumber;
  now(): Date;
}

/**
 * Demonstration records for local development. Every connection nickname is
 * suffixed "(Demo)" and every reference number starts with "DEMO" so demo
 * data can never be mistaken for a real account.
 */
export function createDemoSeed(deps: SeedDependencies): MockDatabaseState {
  const now = deps.now();
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const [primary, neighbour] = DEMO_ACCOUNTS;

  const profiles: Profile[] = DEMO_ACCOUNTS.map((account) => ({
    id: account.id,
    fullName: account.fullName,
    phone: null,
    locale: "en",
    timezone: "Asia/Karachi",
    createdAt: daysAgo(30),
    updatedAt: daysAgo(30),
  }));

  const connection = (
    id: string,
    userId: string,
    fields: Omit<ConnectionRecord, "id" | "userId" | "referenceNumber" | "createdAt" | "updatedAt"> & {
      referenceNumber: string;
      createdDaysAgo: number;
    },
  ): ConnectionRecord => {
    const { referenceNumber, createdDaysAgo, ...rest } = fields;
    return {
      id,
      userId,
      ...rest,
      referenceNumber: deps.protectReferenceNumber(referenceNumber),
      createdAt: daysAgo(createdDaysAgo),
      updatedAt: daysAgo(createdDaysAgo),
    };
  };

  return {
    schemaVersion: MOCK_SCHEMA_VERSION,
    notice: MOCK_DATA_NOTICE,
    seededAt: now.toISOString(),
    users: DEMO_ACCOUNTS.map((account) => ({
      id: account.id,
      email: account.email,
      passwordHash: deps.hashPassword(account.password),
      createdAt: daysAgo(30),
    })),
    profiles,
    connections: [
      connection("e0000000-0000-4000-8000-000000000001", primary.id, {
        providerId: "b1000000-0000-4000-8000-000000000001", // LESCO
        tariffCategoryId: "c1000000-0000-4000-8000-000000000001", // Residential
        nickname: "Home (Demo)",
        referenceNumber: "DEMO 0000 0000 1001",
        meterType: "single_phase",
        meteringMode: "standard",
        sanctionedLoadKw: "5.00",
        meterMultiplier: "1.0000",
        status: "active",
        createdDaysAgo: 21,
      }),
      connection("e0000000-0000-4000-8000-000000000002", primary.id, {
        providerId: "b1000000-0000-4000-8000-000000000004", // IESCO
        tariffCategoryId: "c1000000-0000-4000-8000-000000000005", // Residential TOU
        nickname: "Parents' house (Demo)",
        referenceNumber: "DEMO 0000 0000 2002",
        meterType: "three_phase",
        meteringMode: "time_of_use",
        sanctionedLoadKw: "7.50",
        meterMultiplier: "1.0000",
        status: "inactive",
        createdDaysAgo: 9,
      }),
      connection("e0000000-0000-4000-8000-000000000003", neighbour.id, {
        providerId: "b1000000-0000-4000-8000-000000000002", // K-Electric
        tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
        nickname: "Neighbour flat (Demo)",
        referenceNumber: "DEMO 0000 0000 3003",
        meterType: "single_phase",
        meteringMode: "standard",
        sanctionedLoadKw: null,
        meterMultiplier: "1.0000",
        status: "active",
        createdDaysAgo: 14,
      }),
    ],
  };
}
