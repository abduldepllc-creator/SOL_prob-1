import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { chooseOption, NEIGHBOUR, signIn } from "./helpers";

/**
 * Usage simulator (Phase 4B), on desktop and phone sizes. Demo data only, fresh for each test (fixtures.ts).
 */

const HOME = "e0000000-0000-4000-8000-000000000001";
const field = (page: Page, id: string) => page.locator(`#${id}`);

/** Each project adds its own connection (names kept distinct per project, as in the other specs). */
const PROJECT = {
  "desktop-chromium": { nickname: "E2E Simulate Desk", reference: "05 33333 5555111 U" },
  "mobile-chromium": { nickname: "E2E Simulate Phone", reference: "05 33333 5555222 U" },
} as const;
const project = () => PROJECT[test.info().project.name as keyof typeof PROJECT] ?? PROJECT["desktop-chromium"];
const visibleButton = (page: Page, name: string) => page.getByRole("button", { name }).filter({ visible: true });
const visibleLabel = (page: Page, text: string) => page.getByLabel(text).filter({ visible: true });

test("try a change on the demo home: units and rupees before and after, slab limit crossed", async ({ page }) => {
  await signIn(page);
  await page.goto("/simulator");
  await expect(page.getByRole("heading", { name: "Energy simulator", level: 1 })).toBeVisible();
  const start = page.getByTestId("sim-start");
  // Fresh demo data: no forecast for this cycle yet, so the starting point is the November bill.
  await expect(start).toContainText("Your Nov 2026 bill");
  await expect(start).toContainText("There is no forecast for this cycle yet");

  await page.getByLabel("Appliance").fill("AC");
  await field(page, "quantity").fill("1");
  await field(page, "watts").fill("2000");
  await field(page, "hours").fill("2");
  await field(page, "days").fill("20");
  await field(page, "hours2").fill("0");
  await page.getByRole("button", { name: "Show the change" }).click();

  const result = page.getByTestId("sim-result");
  await expect(result).toContainText("AC: 80 units now, 0 after the change (−80 units).");
  await expect(page.getByTestId("sim-units-bill")).toContainText("378");
  await expect(page.getByTestId("sim-units-bill")).toContainText("298");
  await expect(page.getByTestId("sim-crossing")).toHaveText(/^Drops to 300 units or below \(378 → 298 units\)/);
  await expect(page.getByTestId("sim-change-bill")).toHaveText(/^Rs [\d,]+\.\d\d lower$/);
  await expect(page.getByTestId("sim-money")).toContainText("Estimated charges before taxes");
  await expect(page.getByTestId("sim-money")).toContainText("not guaranteed savings");
  await expect(page.getByText("Not included", { exact: true })).toBeVisible();
  // The typed values stay in the form (the page address); nothing is stored.
  await expect(field(page, "watts")).toHaveValue("2000");
});

test("impossible hours and too many days are rejected", async ({ page }) => {
  await signIn(page);
  await page.goto(`/simulator?connection=${HOME}&go=1&quantity=1&watts=1000&hours=25&days=99`);
  await expect(page.getByText("Hours a day must be from 0 to 24, e.g. 8 or 7.5.")).toBeVisible();
  await expect(page.getByText("Enter days from 0 to 31 (the days in this billing period).")).toBeVisible();
  await expect(page.getByTestId("sim-result")).toHaveCount(0);
  // An appliance using more than the whole bill cannot "save" more than it.
  await page.goto(`/simulator?connection=${HOME}&go=1&quantity=10&watts=2000&hours=24&days=20&quantity2=0`);
  await expect(page.getByText(/A change cannot save more than the home uses/)).toBeVisible();
  await expect(page.getByTestId("sim-result")).toHaveCount(0);
});

test("a new home with no confirmed status: units only, and why", async ({ page }) => {
  await signIn(page);
  const { nickname, reference } = project();
  await page.goto("/connections/new");
  await page.getByLabel("Nickname").fill(nickname);
  await chooseOption(page, "Electricity provider", /LESCO/);
  await page.getByLabel("Reference / consumer number").fill(reference);
  await chooseOption(page, "Tariff category", /^Residential$/);
  await page.getByLabel("Sanctioned load (kW)").fill("2");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(nickname);
  const id = page.url().match(/connections\/([0-9a-f-]{36})/)![1];
  for (const bill of [
    { month: "2026-10", readingDate: "2026-10-25", units: "200" },
    { month: "2026-11", readingDate: "2026-11-24", units: "250" },
  ]) {
    await page.goto(`/bills/new?connection=${id}`);
    await visibleButton(page, "Enter bill details").click();
    await visibleLabel(page, "Billing month").fill(bill.month);
    await visibleLabel(page, "Reading date").fill(bill.readingDate);
    await visibleLabel(page, "Amount payable within due date (Rs)").fill("5,000");
    await visibleLabel(page, "Units billed (kWh)").fill(bill.units);
    await visibleButton(page, "Save bill").click();
    const anyway = visibleButton(page, "Save anyway");
    await expect(page.getByRole("heading", { level: 1 }).or(anyway).first()).toBeVisible();
    if (await anyway.isVisible()) await anyway.click();
    await expect(page).toHaveURL(/\/bills\/[0-9a-f-]{36}$/);
  }

  await page.goto(`/simulator?connection=${id}`);
  await expect(page.getByTestId("sim-start")).toContainText("Your Nov 2026 bill, 25 Oct 2026 to 24 Nov 2026 (30 days)");
  await field(page, "quantity").fill("2");
  await field(page, "watts").fill("100");
  await field(page, "hours").fill("10");
  await field(page, "days").fill("30");
  await field(page, "hours2").fill("8");
  await page.getByRole("button", { name: "Show the change" }).click();
  // 2 × 100 W × 2 hours less × 30 days ÷ 1000 = 12 units less.
  await expect(page.getByTestId("sim-units-bill")).toContainText("250");
  await expect(page.getByTestId("sim-units-bill")).toContainText("238");
  const unitsOnly = page.getByTestId("sim-units-only-bill");
  await expect(unitsOnly).toContainText("Bill: units only");
  await expect(unitsOnly.locator("p").nth(1)).not.toBeEmpty();
  await expect(page.getByTestId("sim-change-bill")).toHaveCount(0);
});

test("a time-of-use home asks for peak and off-peak hours separately", async ({ page }) => {
  await signIn(page);
  await page.goto("/simulator");
  await page.getByRole("link", { name: "Parents' house (Demo)" }).click();
  await expect(page.getByTestId("sim-start")).toContainText("peak 117 + off-peak 303");
  await expect(field(page, "hours")).toHaveCount(0);
  // The provider's peak hours from the sourced tariff notices, next to the hours boxes (information only).
  await expect(page.getByTestId("sim-peak-hours")).toContainText("Your provider’s peak hours");
  await expect(page.getByTestId("sim-peak-hours")).toContainText("Source: S.R.O. 41–51(I)/2026");
  await field(page, "quantity").fill("1");
  await field(page, "watts").fill("1000");
  await field(page, "peak").fill("3");
  await field(page, "offPeak").fill("2");
  await field(page, "days").fill("30");
  await field(page, "peak2").fill("1");
  await field(page, "offPeak2").fill("4");
  await page.getByRole("button", { name: "Show the change" }).click();
  await expect(page.getByTestId("sim-result")).toContainText("peak 90 + off-peak 60 units now, peak 30 + off-peak 120 after the change (the same total units)");
  await expect(page.getByTestId("sim-units-bill")).toContainText("peak 57 + off-peak 363");
  await expect(page.getByTestId("sim-crossing")).toHaveCount(0);
  // "At least" describes the two totals only (no MDI), never the change.
  const money = page.getByTestId("sim-money-bill");
  await expect(money).toContainText(/Before\s*at least Rs/);
  await expect(money).toContainText(/After\s*at least Rs/);
  await expect(page.getByTestId("sim-change-bill")).toHaveText(/^Rs [\d,]+\.\d\d lower$/);
  await expect(money).toContainText("“At least” is about the two bill totals only");

  await field(page, "peak").fill("20");
  await field(page, "offPeak").fill("5");
  await page.getByRole("button", { name: "Show the change" }).click();
  await expect(page.getByText("Peak and off-peak hours together cannot be more than 24 a day.").first()).toBeVisible();
});

test("another user's connection is not found", async ({ page }) => {
  await signIn(page, NEIGHBOUR);
  await page.goto(`/simulator?connection=${HOME}`);
  await expect(page.getByText("We couldn't find that page").first()).toBeVisible();
  await expect(page.getByText("Home (Demo)")).toHaveCount(0);
});
