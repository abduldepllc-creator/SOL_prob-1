import type { ConnectionRecord, MeterRecord, ProtectedReferenceNumber } from "@/domain/connections/types";
import type { Profile } from "@/domain/profiles/types";

import { DEMO_ACCOUNTS } from "./demo-accounts";
import { MOCK_DATA_NOTICE, MOCK_SCHEMA_VERSION, type MockDatabaseState } from "./mock-database";

export interface SeedDependencies {
  hashPassword(password: string): string;
  protectReferenceNumber(raw: string, context: { userId: string; connectionId: string }): ProtectedReferenceNumber;
  now(): Date;
}

/**
 * Demonstration records for local development. Every connection nickname is
 * suffixed "(Demo)" and every reference number starts with "DEMO" so demo
 * data can never be mistaken for a real account. Every connection gets one
 * active meter, like connections created through the app.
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
      referenceNumber: deps.protectReferenceNumber(referenceNumber, { userId, connectionId: id }),
      createdAt: daysAgo(createdDaysAgo),
      updatedAt: daysAgo(createdDaysAgo),
    };
  };

  const meter = (
    id: string,
    owner: ConnectionRecord,
    fields: Pick<MeterRecord, "meteringMode" | "multiplier" | "serialNumber" | "installedAt">,
  ): MeterRecord => ({
    id,
    connectionId: owner.id,
    userId: owner.userId,
    ...fields,
    removedAt: null,
    createdAt: owner.createdAt,
    updatedAt: owner.updatedAt,
  });

  const home = connection("e0000000-0000-4000-8000-000000000001", primary.id, {
    providerId: "b1000000-0000-4000-8000-000000000001", // LESCO
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001", // Residential
    nickname: "Home (Demo)",
    referenceNumber: "DEMO 0000 0000 1001",
    meterType: "single_phase",
    sanctionedLoadKw: "5.00",
    status: "active",
    createdDaysAgo: 21,
  });
  const parents = connection("e0000000-0000-4000-8000-000000000002", primary.id, {
    providerId: "b1000000-0000-4000-8000-000000000004", // IESCO
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001", // Residential (time-of-use is a meter property)
    nickname: "Parents' house (Demo)",
    referenceNumber: "DEMO 0000 0000 2002",
    meterType: "three_phase",
    sanctionedLoadKw: "7.50",
    status: "inactive",
    createdDaysAgo: 9,
  });
  const neighbourFlat = connection("e0000000-0000-4000-8000-000000000003", neighbour.id, {
    providerId: "b1000000-0000-4000-8000-000000000002", // K-Electric
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    nickname: "Neighbour flat (Demo)",
    referenceNumber: "DEMO 0000 0000 3003",
    meterType: "single_phase",
    sanctionedLoadKw: null,
    status: "active",
    createdDaysAgo: 14,
  });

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
    connections: [home, parents, neighbourFlat],
    meters: [
      meter("f0000000-0000-4000-8000-000000000001", home, { meteringMode: "standard", multiplier: "1.0000", serialNumber: null, installedAt: null }),
      meter("f0000000-0000-4000-8000-000000000002", parents, { meteringMode: "time_of_use", multiplier: "1.0000", serialNumber: "DEMO-TOU-2002", installedAt: null }),
      meter("f0000000-0000-4000-8000-000000000003", neighbourFlat, { meteringMode: "standard", multiplier: "1.0000", serialNumber: null, installedAt: null }),
    ],
  };
}
