import type { BillLineItem, BillRecord, BillRegisterReading } from "@/domain/bills/types";
import { CONNECTION_TARIFF_DEFAULTS, type ConnectionRecord, type MeterRecord, type NewConnectionRecord, type ProtectedReferenceNumber } from "@/domain/connections/types";
import type { Profile } from "@/domain/profiles/types";
import type { MeterReadingRecord, ReadingValue } from "@/domain/readings/types";
import { addDays, addMonths, toDateKey, toMonthKey, zonedLocalToInstant, type DateKey } from "@/domain/shared/time";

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
    fields: Omit<NewConnectionRecord, "id" | "referenceNumber"> & {
      referenceNumber: string;
      createdDaysAgo: number;
    },
  ): ConnectionRecord => {
    const { referenceNumber, createdDaysAgo, ...rest } = fields;
    return {
      ...CONNECTION_TARIFF_DEFAULTS,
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

  const meters = [
    meter("f0000000-0000-4000-8000-000000000001", home, { meteringMode: "standard", multiplier: "1.0000", serialNumber: "DEMO-OLD-1001", installedAt: null }),
    meter("f0000000-0000-4000-8000-000000000002", parents, { meteringMode: "time_of_use", multiplier: "1.0000", serialNumber: "DEMO-TOU-2002", installedAt: null }),
    meter("f0000000-0000-4000-8000-000000000003", neighbourFlat, { meteringMode: "standard", multiplier: "1.0000", serialNumber: null, installedAt: null }),
  ];
  const activity = createDemoActivity(now, { home, parents, neighbourFlat }, meters);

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
    meters: activity.meters,
    readings: activity.readings,
    meterSettingCorrections: [],
    bills: activity.bills,
    documents: [],
    ocrExtractions: [],
  };
}

// ---------------------------------------------------------------------------
// Demo readings and bills (deterministic; dates relative to the seed time)
// ---------------------------------------------------------------------------

export const DEMO_NEW_HOME_METER_ID = "f0000000-0000-4000-8000-000000000004";
/** Days before seeding when the Home (Demo) meter was replaced. */
export const DEMO_REPLACEMENT_DAYS_AGO = 70;

const seqId = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fixed2 = (units: number) => (Math.round(units * 100) / 100).toFixed(2);
const total = (value: number): ReadingValue[] => [{ register: "total", value: fixed2(value), rolledOver: false, dialDigits: null }];
const tou = (peak: number, offPeak: number): ReadingValue[] => [
  { register: "peak", value: fixed2(peak), rolledOver: false, dialDigits: null },
  { register: "off_peak", value: fixed2(offPeak), rolledOver: false, dialDigits: null },
];
/** A gentle, repeatable daily-usage pattern (no randomness). */
const dailyUnits = (base: number, i: number) => base + ((i * 7) % 5) - 2 + (i % 9 === 0 ? 3 : 0);

function createDemoActivity(
  now: Date,
  c: { home: ConnectionRecord; parents: ConnectionRecord; neighbourFlat: ConnectionRecord },
  baseMeters: MeterRecord[],
) {
  const today = toDateKey(now.getTime());
  const at = (day: DateKey, time = "09:00") => new Date(zonedLocalToInstant(`${day}T${time}`)!).toISOString();
  const readings: MeterReadingRecord[] = [];
  let n = 0;
  const add = (
    connection: ConnectionRecord,
    meterId: string,
    day: DateKey,
    values: ReadingValue[],
    extra: Partial<MeterReadingRecord> = {},
  ): MeterReadingRecord => {
    const record: MeterReadingRecord = {
      id: seqId("a2000000", ++n),
      userId: connection.userId,
      connectionId: connection.id,
      meterId,
      readAt: at(day),
      kind: "regular",
      source: "manual_entry",
      status: "confirmed",
      supersedesId: null,
      correctionReason: null,
      notes: null,
      values,
      createdAt: at(day, "09:05"),
      ...extra,
    };
    readings.push(record);
    return record;
  };

  // Home (Demo): old meter for ~6 months, replaced DEMO_REPLACEMENT_DAYS_AGO days ago.
  const [oldHome, parentsMeter, neighbourMeter] = baseMeters;
  const replacedOn = addDays(today, -DEMO_REPLACEMENT_DAYS_AGO);
  const meters: MeterRecord[] = [
    { ...oldHome, installedAt: null, removedAt: replacedOn },
    parentsMeter,
    neighbourMeter,
    {
      id: DEMO_NEW_HOME_METER_ID,
      connectionId: c.home.id,
      userId: c.home.userId,
      serialNumber: "DEMO-NEW-1004",
      meteringMode: "standard",
      multiplier: "1.0000",
      installedAt: replacedOn,
      removedAt: null,
      createdAt: at(replacedOn, "12:00"),
      updatedAt: at(replacedOn, "12:00"),
    },
  ];

  let value = 15230;
  for (let i = 0, daysAgo = 180; daysAgo > DEMO_REPLACEMENT_DAYS_AGO; i++, daysAgo -= 10) {
    const day = addDays(today, -daysAgo);
    if (i === 6) {
      // A typo that was later corrected: the original stays in history.
      const typo = add(c.home, oldHome.id, day, total(value * 10), { notes: "Demo: extra digit typed by mistake" });
      add(c.home, oldHome.id, day, total(value), {
        source: "correction",
        supersedesId: typo.id,
        correctionReason: "Demo: fixed a typing mistake",
        createdAt: at(day, "18:00"),
      });
    } else {
      add(c.home, oldHome.id, day, total(value));
    }
    value += dailyUnits(11, i) * 10;
  }
  add(c.home, oldHome.id, replacedOn, total(value), { kind: "closing", source: "meter_replacement", readAt: at(replacedOn, "10:00") });
  add(c.home, DEMO_NEW_HOME_METER_ID, replacedOn, total(0), { kind: "opening", source: "meter_replacement", readAt: at(replacedOn, "12:00") });

  // New meter: weekly-ish readings with one long gap (missing data) and one unusually high week.
  let fresh = 0;
  const newMeterDays = [63, 56, 49, 42, 35, 17, 10, 3];
  newMeterDays.forEach((daysAgo, i) => {
    const previousDaysAgo = i === 0 ? DEMO_REPLACEMENT_DAYS_AGO : newMeterDays[i - 1];
    const perDay = daysAgo === 10 ? 31 : dailyUnits(12, i);
    fresh += perDay * (previousDaysAgo - daysAgo);
    add(c.home, DEMO_NEW_HOME_METER_ID, addDays(today, -daysAgo), total(fresh), daysAgo === 10 ? { notes: "Demo: guests staying, AC running all day" } : {});
  });

  // Parents' house (Demo): time-of-use meter, every 15 days.
  let peak = 4210;
  let offPeak = 18950;
  for (let i = 0, daysAgo = 150; daysAgo >= 5; i++, daysAgo -= 15) {
    add(c.parents, parentsMeter.id, addDays(today, -daysAgo), tou(peak, offPeak));
    peak += dailyUnits(3, i) * 15;
    offPeak += dailyUnits(9, i) * 15;
  }

  // Neighbour flat (Demo): a few readings of another user (cross-user tests).
  [40, 25, 8].forEach((daysAgo, i) => add(c.neighbourFlat, neighbourMeter.id, addDays(today, -daysAgo), total(8100 + i * 120)));

  // Demo bills. Amounts are illustrative demo values, NOT calculated from any tariff.
  const bills: BillRecord[] = [];
  let lineItemId = 0;
  const item = (type: BillLineItem["type"], label: string, rupees: number): BillLineItem => ({
    id: seqId("a4000000", ++lineItemId),
    type,
    label,
    amountPaisa: Math.round(rupees * 100),
  });
  const bill = (
    index: number,
    connection: ConnectionRecord,
    monthsAgo: number,
    registers: BillRegisterReading[],
    unitsBilled: string,
    lineItems: BillLineItem[],
    amountPayablePaisa?: number,
  ) => {
    const month = addMonths(toMonthKey(today), -monthsAgo);
    const sum = lineItems.reduce((acc, li) => acc + li.amountPaisa, 0);
    const payable = amountPayablePaisa ?? sum;
    bills.push({
      id: seqId("a3000000", index),
      userId: connection.userId,
      connectionId: connection.id,
      billingMonth: month,
      readingDate: `${month}-24`,
      issueDate: `${month}-27`,
      dueDate: `${addMonths(month, 1)}-08`,
      unitsBilled,
      mdiKw: null,
      amountPayablePaisa: payable,
      // Demo late amount: a fixed illustrative difference, not a surcharge rule.
      amountAfterDueDatePaisa: payable + 150_000,
      tariffCategoryId: connection.tariffCategoryId,
      entryMethod: "manual",
      fieldSources: {},
      registers,
      lineItems,
      createdAt: at(`${month}-28`),
      updatedAt: at(`${month}-28`),
    });
  };
  const reg = (previous: number, current: number): BillRegisterReading[] => [
    { register: "total", previousReading: fixed2(previous), currentReading: fixed2(current) },
  ];
  // [monthsAgo, previous, current, energy, fpa, taxes] — fixed demo amounts in rupees.
  const homeBills: [number, number, number, number, number, number][] = [
    [5, 16100, 16420, 11850, 790, 2210],
    [4, 16420, 16765, 12930, 860, 2390],
    [3, 16765, 17090, 12010, 815, 2280],
    [2, 0, 340, 12570, 840, 2350],
    [1, 340, 690, 13020, 880, 2430],
  ];
  homeBills.forEach(([monthsAgo, previous, current, energy, fpa, taxes], i) => {
    const units = current - previous;
    const lineItems = [
      item("energy", "Energy charges (demo)", energy),
      item("fixed_charges", "Fixed charges (demo)", 200),
      item("fpa", "Fuel price adjustment (demo)", fpa),
      item("taxes", "Taxes (demo)", taxes),
      item("other", "TV fee (demo)", 35),
      ...(monthsAgo === 3 ? [item("credit", "Relief (demo)", -500)] : []),
    ];
    // The oldest demo bill's charges deliberately do not add up, to show the neutral reconciliation warning.
    const payable = monthsAgo === 5 ? lineItems.reduce((a, li) => a + li.amountPaisa, 0) + 25_000 : undefined;
    bill(i + 1, c.home, monthsAgo, reg(previous, current), fixed2(units), lineItems, payable);
  });
  const parentsBills: [number, [number, number], [number, number], number, number][] = [
    [2, [4300, 4390], [19200, 19470], 14150, 2620],
    [1, [4390, 4480], [19470, 19740], 14480, 2690],
  ];
  parentsBills.forEach(([monthsAgo, p, o, energy, taxes], i) => {
    const units = p[1] - p[0] + (o[1] - o[0]);
    bill(
      10 + i,
      c.parents,
      monthsAgo,
      [
        { register: "peak", previousReading: fixed2(p[0]), currentReading: fixed2(p[1]) },
        { register: "off_peak", previousReading: fixed2(o[0]), currentReading: fixed2(o[1]) },
      ],
      fixed2(units),
      [item("energy", "Energy charges (demo)", energy), item("fixed_charges", "Fixed charges (demo)", 1000), item("taxes", "Taxes (demo)", taxes)],
    );
  });

  return { meters, readings, bills };
}
