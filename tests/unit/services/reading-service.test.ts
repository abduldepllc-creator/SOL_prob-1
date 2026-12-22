import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { DEMO_NEW_HOME_METER_ID } from "@/data/mock/seed";
import { toLocalDateTime } from "@/domain/shared/time";
import { createConnectionService } from "@/services/connection-service";
import { createReadingService } from "@/services/reading-service";
import { createUsageService } from "@/services/usage-service";

import { createTestContext } from "../../support/test-repositories";

const [demo, neighbour] = DEMO_ACCOUNTS;
const HOME = "e0000000-0000-4000-8000-000000000001";
const PARENTS = "e0000000-0000-4000-8000-000000000002";
const OLD_HOME_METER = "f0000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-01T12:00:00Z"); // 17:00 in Karachi; the test seed is created at 2026-12-01T00:00Z

function setup() {
  const ctx = createTestContext();
  const service = createReadingService({ repos: ctx.repos, now: () => NOW });
  return { ...ctx, service };
}

async function latest(service: ReturnType<typeof setup>["service"], connectionId = HOME) {
  const history = await service.history(demo.id, connectionId);
  if (!history.ok) throw new Error("history");
  const item = history.value.find((r) => r.effective)!;
  return { item, value: Number(item.values[0].value) };
}

const total = (value: string | number, extra: Record<string, unknown> = {}) => ({ total: { value: String(value), ...extra } });

describe("reading service", () => {
  it("saves a reading on the active meter and reports units since the previous one", async () => {
    const { service } = setup();
    const { value } = await latest(service);
    const result = await service.submit(demo.id, { connectionId: HOME, readAt: "2026-12-01T10:00", values: total(value + 42.5) });
    expect(result).toMatchObject({ ok: true, value: { status: "saved", confirmed: true, unitsSincePrevious: "42.500000" } });
    const history = await service.history(demo.id, HOME);
    expect(history.ok && history.value[0]).toMatchObject({ meterId: DEMO_NEW_HOME_METER_ID, source: "manual_entry", effective: true });
  });

  it("asks what happened when a value is lower than the previous reading", async () => {
    const { service } = setup();
    const { value } = await latest(service);
    const lower = await service.submit(demo.id, { connectionId: HOME, readAt: "2026-12-01T10:00", values: total(value - 5) });
    expect(lower).toMatchObject({ ok: true, value: { status: "needs_resolution", lowerThanPrevious: ["total"] } });
    // Nothing was stored.
    expect((await latest(service)).value).toBe(value);

    const kept = await service.submit(demo.id, { connectionId: HOME, readAt: "2026-12-01T10:00", values: total(value - 5), saveAsUnconfirmed: true });
    expect(kept).toMatchObject({ ok: true, value: { status: "saved", confirmed: false, unitsSincePrevious: null } });
    const history = await service.history(demo.id, HOME);
    expect(history.ok && history.value[0]).toMatchObject({ status: "unconfirmed", effective: false });
  });

  it("accepts a rollover with the number of dial digits", async () => {
    const { service, repos } = setup();
    // A 4-digit dial at 9990 rolls over to 0015 (25 units).
    const created = await createConnectionService({ repos, protector: setup().protector }).create(demo.id, {
      nickname: "Rollover",
      providerId: "b1000000-0000-4000-8000-000000000001",
      tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
      referenceNumber: "ROLL 0000 1234",
      meterType: "single_phase",
      meteringMode: "standard",
      meterMultiplier: "",
      status: "active",
    });
    if (!created.ok) throw new Error("setup");
    const id = created.value.id;
    expect((await service.submit(demo.id, { connectionId: id, readAt: "2026-11-20T09:00", values: total("9990") })).ok).toBe(true);
    const missingDigits = await service.submit(demo.id, { connectionId: id, readAt: "2026-11-30T09:00", values: total("15", { rolledOver: true }) });
    expect(!missingDigits.ok && missingDigits.error.fieldErrors?.["values.total.dialDigits"]).toBeTruthy();
    const rolled = await service.submit(demo.id, { connectionId: id, readAt: "2026-11-30T09:00", values: total("15", { rolledOver: true, dialDigits: "4" }) });
    expect(rolled).toMatchObject({ ok: true, value: { status: "saved", unitsSincePrevious: "25.000000" } });
  });

  it("rejects future readings and duplicate times", async () => {
    const { service } = setup();
    const { item, value } = await latest(service);
    const future = await service.submit(demo.id, { connectionId: HOME, readAt: "2026-12-02T09:00", values: total(value + 1) });
    expect(!future.ok && future.error.fieldErrors?.readAt?.[0]).toMatch(/future/);
    const duplicate = await service.submit(demo.id, {
      connectionId: HOME,
      readAt: toLocalDateTime(Date.parse(item.readAt)),
      values: total(value + 1),
    });
    expect(!duplicate.ok && duplicate.error.fieldErrors?.readAt?.[0]).toMatch(/already has a reading/);
  });

  it("checks a backdated reading against the previous and the next reading", async () => {
    const { service } = setup();
    const history = await service.history(demo.id, HOME);
    if (!history.ok) throw new Error("history");
    const newMeter = history.value.filter((r) => r.effective && r.meterId === DEMO_NEW_HOME_METER_ID).reverse();
    const [a, b] = [newMeter[1], newMeter[2]]; // two consecutive readings
    const between = (Date.parse(a.readAt) + Date.parse(b.readAt)) / 2;
    const tooHigh = await service.submit(demo.id, {
      connectionId: HOME,
      readAt: toLocalDateTime(between),
      values: total(Number(b.values[0].value) + 1),
    });
    expect(!tooHigh.ok && tooHigh.error.fieldErrors?.["values.total.value"]?.[0]).toMatch(/higher than a later/);
    const fits = await service.submit(demo.id, {
      connectionId: HOME,
      readAt: toLocalDateTime(between),
      values: total((Number(a.values[0].value) + Number(b.values[0].value)) / 2),
    });
    expect(fits.ok && fits.value.status).toBe("saved");
  });

  it("corrects a reading by superseding it; the original stays in history", async () => {
    const { service } = setup();
    const { item, value } = await latest(service);
    const corrected = await service.correct(demo.id, {
      connectionId: HOME,
      supersedesId: item.id,
      correctionReason: "Misread the last digit",
      readAt: toLocalDateTime(Date.parse(item.readAt)),
      values: total(value + 3),
    });
    expect(corrected).toMatchObject({ ok: true, value: { status: "saved" } });
    const history = await service.history(demo.id, HOME);
    if (!history.ok) throw new Error("history");
    const original = history.value.find((r) => r.id === item.id)!;
    expect(original).toMatchObject({ effective: false, supersededById: expect.any(String) });
    expect(history.value.find((r) => r.id === original.supersededById)).toMatchObject({
      source: "correction",
      correctionReason: "Misread the last digit",
      effective: true,
    });
    const again = await service.correct(demo.id, {
      connectionId: HOME,
      supersedesId: item.id,
      correctionReason: "Second try",
      readAt: toLocalDateTime(Date.parse(item.readAt)),
      values: total(value + 4),
    });
    expect(!again.ok && again.error.code).toBe("CONFLICT");
  });

  it("requires peak and off-peak values on a time-of-use meter", async () => {
    const { service } = setup();
    const onlyTotal = await service.submit(demo.id, { connectionId: PARENTS, readAt: "2026-12-01T09:00", values: total(1) });
    expect(!onlyTotal.ok && onlyTotal.error.fieldErrors?.["values.peak.value"]).toBeTruthy();
  });

  it("replaces a meter atomically: final reading, new meter and opening reading together", async () => {
    const { service, repos } = setup();
    const { value } = await latest(service);
    const base = {
      connectionId: HOME,
      oldMeterId: DEMO_NEW_HOME_METER_ID,
      replacedOn: "2026-12-01",
      closingReadAt: "2026-12-01T09:00",
      closingValues: total(value + 10),
      serialNumber: "SN-NEW-2",
      meteringMode: "time_of_use",
      multiplier: "1",
      openingReadAt: "2026-12-01T11:00",
    };
    // Missing off-peak opening value: nothing must change.
    const invalid = await service.replaceMeter(demo.id, { ...base, openingValues: { peak: { value: "0" } } });
    expect(!invalid.ok && invalid.error.fieldErrors?.["openingValues.off_peak.value"]).toBeTruthy();
    const before = await repos.meters.listByConnection(demo.id, HOME);
    expect(before.filter((m) => m.removedAt === null).map((m) => m.id)).toEqual([DEMO_NEW_HOME_METER_ID]);

    const replaced = await service.replaceMeter(demo.id, { ...base, openingValues: { peak: { value: "0" }, off_peak: { value: "0" } } });
    if (!replaced.ok) throw new Error(JSON.stringify(replaced.error));
    const meters = await repos.meters.listByConnection(demo.id, HOME);
    expect(meters.filter((m) => m.removedAt === null).map((m) => m.id)).toEqual([replaced.value.meterId]);
    expect(meters.find((m) => m.id === DEMO_NEW_HOME_METER_ID)?.removedAt).toBe("2026-12-01");
    const readings = await repos.readings.listByConnection(demo.id, HOME);
    expect(readings.filter((r) => r.source === "meter_replacement").slice(-2).map((r) => r.kind)).toEqual(["closing", "opening"]);
  });

  it("locks metering settings once readings exist and records corrections that recalculate usage", async () => {
    const { service, repos, protector } = setup();
    const connections = createConnectionService({ repos, protector });
    const home = await connections.get(demo.id, HOME);
    expect(home.ok && home.value.meter?.settingsLocked).toBe(true);

    const usage = createUsageService({ repos, now: () => NOW });
    const before = await usage.connectionUsage(demo.id, HOME);
    const missingConfirmation = await service.correctMeterSetting(demo.id, {
      setting: "multiplier",
      connectionId: HOME,
      meterId: DEMO_NEW_HOME_METER_ID,
      newValue: "2",
      reason: "Entered 1 by mistake; the bill says 2",
    });
    expect(!missingConfirmation.ok && missingConfirmation.error.fieldErrors?.confirmed).toBeTruthy();
    const corrected = await service.correctMeterSetting(demo.id, {
      setting: "multiplier",
      connectionId: HOME,
      meterId: DEMO_NEW_HOME_METER_ID,
      newValue: "2",
      reason: "Entered 1 by mistake; the bill says 2",
      confirmed: true,
    });
    expect(corrected).toMatchObject({ ok: true, value: { oldValue: "1.0000", newValue: "2.0000" } });
    expect(await service.settingCorrections(demo.id, HOME)).toHaveLength(1);
    const after = await usage.connectionUsage(demo.id, HOME);
    const unitsOf = (u: typeof before) =>
      u.ok ? u.value.events.filter((e) => e.type === "reading" && e.units && e.meterLabel.includes("DEMO-NEW")).map((e) => (e.type === "reading" ? Number(e.units) : 0)) : [];
    expect(unitsOf(after)).toEqual(unitsOf(before).map((u) => u * 2));
    // The old meter's usage is unchanged.
    const old = await repos.meters.listByConnection(demo.id, HOME);
    expect(old.find((m) => m.id === OLD_HOME_METER)?.multiplier).toBe("1.0000");
  });

  it("never lets another user read or write a connection's readings", async () => {
    const { service } = setup();
    const { item } = await latest(service);
    const submit = await service.submit(neighbour.id, { connectionId: HOME, readAt: "2026-12-01T09:00", values: total(1) });
    expect(!submit.ok && submit.error.code).toBe("NOT_FOUND");
    const correct = await service.correct(neighbour.id, {
      connectionId: HOME,
      supersedesId: item.id,
      correctionReason: "not mine",
      readAt: "2026-12-01T09:00",
      values: total(1),
    });
    expect(!correct.ok && correct.error.code).toBe("NOT_FOUND");
    const history = await service.history(neighbour.id, HOME);
    expect(!history.ok && history.error.code).toBe("NOT_FOUND");
    const replace = await service.replaceMeter(neighbour.id, {
      connectionId: HOME,
      oldMeterId: DEMO_NEW_HOME_METER_ID,
      replacedOn: "2026-12-01",
      closingReadAt: "2026-12-01T09:00",
      closingValues: total(1),
      meteringMode: "standard",
      openingReadAt: "2026-12-01T10:00",
      openingValues: total(0),
    });
    expect(!replace.ok && replace.error.code).toBe("NOT_FOUND");
    const setting = await service.correctMeterSetting(neighbour.id, {
      setting: "multiplier",
      connectionId: HOME,
      meterId: DEMO_NEW_HOME_METER_ID,
      newValue: "5",
      reason: "attack",
      confirmed: true,
    });
    expect(!setting.ok && setting.error.code).toBe("NOT_FOUND");
  });
});
