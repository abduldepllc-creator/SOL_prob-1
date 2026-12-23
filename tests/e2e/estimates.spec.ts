import { expect, test, type Page } from "@playwright/test";

import { chooseOption, signIn } from "./helpers";

/**
 * Bill estimate screen, Tariffs page and dashboard card. SYNTHETIC rates only
 * (mock adapter). Fixed past dates are used, so results do not depend on the
 * day the tests run. Desktop and mobile share one in-memory server, so each
 * project creates its own connection.
 */

const PROJECT = {
  "desktop-chromium": { nickname: "E2E Estimate Desk", reference: "05 33333 4444555 U" },
  "mobile-chromium": { nickname: "E2E Estimate Phone", reference: "05 33333 4444666 U" },
} as const;
const project = () => PROJECT[test.info().project.name as keyof typeof PROJECT] ?? PROJECT["desktop-chromium"];

const visible = (page: Page) => ({
  label: (text: string) => page.getByLabel(text, { exact: true }).filter({ visible: true }),
  button: (name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }),
  testId: (id: string) => page.getByTestId(id).filter({ visible: true }),
});

async function addReading(page: Page, connectionId: string, readAt: string, value: string) {
  await page.goto(`/readings?connection=${connectionId}`);
  const form = page.getByRole("form", { name: "Add reading" }).filter({ visible: true });
  await form.getByLabel("Date and time of the reading").fill(readAt);
  await form.getByLabel("Meter reading (kWh)").fill(value);
  await form.getByRole("button", { name: "Save reading" }).click();
  await expect(page.getByText(/Reading saved\./).first()).toBeVisible();
}

test("estimate a cycle: confirm status, enter a start, February under both versions, December with sales tax", async ({ page }) => {
  const { nickname, reference } = project();
  await signIn(page);

  // A residential connection whose status is not confirmed yet.
  await page.goto("/connections/new");
  await page.getByLabel("Nickname").fill(nickname);
  await chooseOption(page, "Electricity provider", /LESCO/);
  await page.getByLabel("Reference / consumer number").fill(reference);
  await chooseOption(page, "Tariff category", /^Residential$/);
  await page.getByLabel("Sanctioned load (kW)").fill("2");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(nickname);
  const connectionId = page.url().match(/connections\/([0-9a-f-]{36})/)![1];

  // No bill: the screen asks where the cycle starts.
  await page.getByRole("link", { name: /Bill estimate/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/connections/${connectionId}/estimate`));
  const v = visible(page);
  await expect(v.testId("synthetic-rates-banner")).toContainText("Synthetic — not real rates");
  await expect(v.testId("estimate-refusal")).toHaveAttribute("data-reason", "needs_start");
  await v.label("Start reading date").fill("2026-01-20");
  await v.label("Meter reading at start").fill("1000");
  await v.button("Use this start").click();
  await expect(v.testId("estimate-refusal")).toHaveAttribute("data-reason", "needs_reading");

  // A reading in February, then the next reading date.
  await addReading(page, connectionId, "2026-02-15T10:00", "1150");
  await page.goto(`/connections/${connectionId}/estimate?startDate=2026-01-20&startTotal=1000`);
  await expect(v.testId("cycle-usage")).toHaveText("150 units");
  await v.label("Next reading date").fill("2026-02-20");
  await v.button("Show estimate").click();

  // Status not confirmed: a clear refusal with the action to take.
  const refusal = v.testId("estimate-refusal");
  await expect(refusal).toHaveAttribute("data-reason", "status_not_confirmed");
  await refusal.getByRole("link", { name: "Confirm status" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Edit");
  await page.getByLabel("Residential status on your bill").filter({ visible: true }).selectOption({ label: "Unprotected (non-protected)" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`/connections/${connectionId}$`));

  // February 2026: the later version's start date is uncertain, so both are shown, never blended.
  await page.goto(`/connections/${connectionId}/estimate?startDate=2026-01-20&startTotal=1000&nextReadingDate=2026-02-20`);
  await expect(v.testId("estimate-result")).toBeVisible();
  const cards = v.testId("version-estimate");
  await expect(cards).toHaveCount(2);
  await expect(page.getByText(/started on a day between 1 Feb 2026 and 28 Feb 2026|started on a day between 2026-02-01 and 2026-02-28/).filter({ visible: true })).toBeVisible();
  await expect(cards.nth(0)).toContainText("SYNTHETIC-A");
  await expect(cards.nth(0)).toContainText("In force in this period");
  await expect(cards.nth(0).getByTestId("charges-before-taxes")).toHaveText("Rs 900.00");
  await expect(cards.nth(1)).toContainText("SYNTHETIC-B");
  await expect(cards.nth(1).getByTestId("charges-before-taxes")).toHaveText("Rs 1,060.00");

  // December 2026: one version, sales tax as a separate line, what is not included, the source and the date checked.
  await addReading(page, connectionId, "2026-11-25T10:00", "2150");
  await page.goto(`/connections/${connectionId}/estimate?startDate=2026-11-01&startTotal=2000`);
  await v.label("Next reading date").fill("2026-12-01");
  await v.button("Show estimate").click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByTestId("charges-before-taxes")).toHaveText("Rs 1,135.00");
  await expect(cards.first()).toContainText("Estimated charges before taxes");
  await expect(cards.first().getByTestId("sales-tax-line")).toContainText("Rs 113.50");
  await expect(cards.first().getByTestId("estimate-source")).toContainText("Rates last checked");
  await expect(cards.first().getByTestId("estimate-source")).toContainText("SYNTHETIC TEST DATA");
  await expect(cards.first().getByTestId("synthetic-badge")).toBeVisible();
  const notIncluded = v.testId("not-included");
  for (const item of ["Electricity duty", "PTV fee", "Debt service surcharge", "Further tax", "Fuel charges adjustment"]) {
    await expect(notIncluded).toContainText(item);
  }
  await expect(v.testId("estimate-scope")).toContainText("This is not a forecast");
  await expect(page.getByText(/DRAFT|99\.00/)).toHaveCount(0);

});

test("dashboard card leads to the demo Home estimate, whose bill and readings agree", async ({ page }) => {
  await signIn(page);
  const card = page.getByTestId("dashboard-estimate-link").filter({ visible: true });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/estimate$/);
  const v = visible(page);
  await expect(v.testId("synthetic-rates-banner")).toBeVisible();
  // The cycle starts at the last demo bill's printed reading, and the demo readings after it are higher.
  await expect(v.testId("cycle-summary")).toContainText("Present reading on your");
  await expect(page.getByText(/do not agree/).filter({ visible: true })).toHaveCount(0);
  await v.button("Show estimate").click();
  // The demo seed follows the real date, so the result depends on the run date: an estimate while the synthetic
  // tariff covers the cycle, or the "no approved tariff" refusal after it. Never a reading conflict.
  await expect(v.testId("estimate-result").or(v.testId("estimate-refusal"))).toBeVisible();
  await expect(v.testId("estimate-refusal").filter({ hasText: /do not agree/ })).toHaveCount(0);
});

test("tariffs page is read-only reference with sources, peak hours and the synthetic warning", async ({ page }) => {
  await signIn(page);
  await page.goto("/tariffs");
  const v = visible(page);
  await expect(v.testId("synthetic-rates-banner")).toBeVisible();
  const versions = v.testId("tariff-version");
  await expect(versions.first()).toContainText("SYNTHETIC-B");
  await expect(versions.first()).toContainText("Exact start unknown");
  await expect(versions.first().getByTestId("peak-hours")).toContainText("for information only");
  await expect(page.getByText(/SYNTHETIC-DRAFT|99\.00/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /save|edit|delete/i }).filter({ visible: true })).toHaveCount(0);
  await page.getByRole("link", { name: "TESCO" }).filter({ visible: true }).click();
  await expect(page.getByText(/Not applied for TESCO/).filter({ visible: true })).toBeVisible();
});
