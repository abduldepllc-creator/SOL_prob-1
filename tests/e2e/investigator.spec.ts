import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { chooseOption, NEIGHBOUR, signIn } from "./helpers";

/**
 * Bill investigator (Phase 4A), on desktop and phone sizes. Demo and
 * synthetic bills only. Desktop and mobile share one in-memory server, so
 * each project creates its own connection for the bills it adds.
 */

const PROJECT = {
  "desktop-chromium": { nickname: "E2E Investigate Desk", reference: "05 33333 4444111 U" },
  "mobile-chromium": { nickname: "E2E Investigate Phone", reference: "05 33333 4444222 U" },
} as const;
const project = () => PROJECT[test.info().project.name as keyof typeof PROJECT] ?? PROJECT["desktop-chromium"];
const HOME = "e0000000-0000-4000-8000-000000000001";

const visible = (page: Page) => ({
  label: (text: string) => page.getByLabel(text).filter({ visible: true }),
  button: (name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }),
  testId: (id: string) => page.getByTestId(id).filter({ visible: true }),
});

/** The parts of the split, read from the page, add up exactly to the total (in paisa). */
async function expectExactSplit(page: Page, kind: "previous" | "same_month_last_year") {
  const section = visible(page).testId(`comparison-${kind}`);
  const parts = await section.locator("[data-part]").evaluateAll((rows) => rows.map((r) => Number(r.getAttribute("data-paisa"))));
  expect(parts).toHaveLength(9);
  const total = Number(await section.getByTestId("split-total").getAttribute("data-paisa"));
  expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
  await expect(section.locator('[data-part="not_explained"]')).toBeVisible();
}

async function createConnection(page: Page) {
  const { nickname, reference } = project();
  await page.goto("/connections/new");
  await page.getByLabel("Nickname").fill(nickname);
  await chooseOption(page, "Electricity provider", /LESCO/);
  await page.getByLabel("Reference / consumer number").fill(reference);
  await chooseOption(page, "Tariff category", /^Residential$/);
  await page.getByLabel("Sanctioned load (kW)").fill("2");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(nickname);
  return page.url().match(/connections\/([0-9a-f-]{36})/)![1];
}

async function addBill(page: Page, connectionId: string, bill: { month: string; readingDate: string; units: string; amount: string; estimated?: "Yes, estimated" }) {
  const v = visible(page);
  await page.goto(`/bills/new?connection=${connectionId}`);
  await v.button("Enter bill details").click();
  await v.label("Billing month").fill(bill.month);
  await v.label("Reading date").fill(bill.readingDate);
  await v.label("Amount payable within due date (Rs)").fill(bill.amount);
  await v.label("Units billed (kWh)").fill(bill.units);
  if (bill.estimated) await v.label("Does the bill say the reading was estimated?").selectOption({ label: bill.estimated });
  await v.button("Save bill").click();
  const anyway = v.button("Save anyway");
  await expect(page.getByRole("heading", { level: 1 }).or(anyway).first()).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(page).toHaveURL(/\/bills\/[0-9a-f-]{36}$/);
}

test("demo Home: the newest bill against the previous one, split exactly, and an older bill with a credit", async ({ page }) => {
  await signIn(page);
  const v = visible(page);
  await page.goto("/investigator");
  await expect(page.getByText("Coming in a future phase")).toHaveCount(0);
  await expect(v.testId("investigator-summary")).toContainText("Bill for");
  await expect(v.testId("comparison-previous")).toContainText("Compared with the previous bill");
  await expect(v.testId("comparison-previous").getByTestId("key-numbers")).toContainText("Units per day");
  await expectExactSplit(page, "previous");
  await expect(v.testId("investigator-method")).toContainText("How this is worked out");

  // The third newest demo bill has a Rs 500 demo credit. Choose it with the bill picker.
  await page.getByRole("navigation", { name: "Choose a bill" }).filter({ visible: true }).getByRole("link").nth(2).click();
  await expect(v.testId("findings-bill").locator('[data-code="credits"]')).toContainText("Rs 500 of credits");
  await expectExactSplit(page, "previous");
});

test("own bills: no charges entered and an estimated reading (worked example 2)", async ({ page }) => {
  await signIn(page);
  const v = visible(page);
  const id = await createConnection(page);
  await addBill(page, id, { month: "2026-09", readingDate: "2026-09-24", units: "300", amount: "9,000" });
  await addBill(page, id, { month: "2026-10", readingDate: "2026-10-24", units: "240", amount: "7,000" });
  await addBill(page, id, { month: "2026-11", readingDate: "2026-11-23", units: "330", amount: "10,500", estimated: "Yes, estimated" });
  await expect(page.getByText("Estimated (as the bill says)")).toBeVisible();

  await v.button(/What changed\?/).or(page.getByRole("link", { name: /What changed\?/ }).filter({ visible: true })).first().click();
  await expect(page).toHaveURL(/\/investigator\?connection=.*&bill=/);
  await expect(v.testId("worth-checking")).toBeVisible();
  await expect(v.testId("findings-bill").locator('[data-code="reading_estimated"]')).toHaveAttribute("data-level", "worth_checking");
  const previous = v.testId("comparison-previous");
  await expect(previous.locator('[data-code="use_change"]')).toContainText("Units per day rose by 38%");
  await expect(previous.getByTestId("units-split")).toContainText("Of the +90 units, 0 come from the different number of days and +90 from using more per day.");
  await expect(previous.getByTestId("split-limited")).toBeVisible();
  await expect(previous.locator('[data-part="not_explained"]')).toHaveAttribute("data-paisa", "350000");
  await expectExactSplit(page, "previous");

  // The oldest bill is the first one: nothing to compare.
  await page.getByRole("navigation", { name: "Choose a bill" }).filter({ visible: true }).getByRole("link").last().click();
  await expect(v.testId("findings-bill").locator('[data-code="first_bill"]')).toBeVisible();
  await expect(page.getByTestId("comparison-previous").filter({ visible: true })).toHaveCount(0);
});

test("another user's connection or bill is not found", async ({ page }) => {
  await signIn(page, NEIGHBOUR);
  await page.goto(`/investigator?connection=${HOME}`);
  await expect(page.getByText("We couldn't find that page").first()).toBeVisible();
  await expect(page.getByText("Home (Demo)")).toHaveCount(0);
  // A demo user's bill id, asked for by the neighbour.
  await page.goto(`/investigator?bill=a3000000-0000-4000-8000-000000000001`);
  await expect(page.getByText("We couldn't find that page").first()).toBeVisible();
});
