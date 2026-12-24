import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { chooseOption, signIn } from "./helpers";

/**
 * Bill estimate screen, Tariffs page and dashboard card, with the owner-approved
 * real rates the mock adapter serves by default (round 5; the amounts come from
 * LESCO CY2026-V1 and CY2026-V2, FFCA-2026-12 and QTA-Q3-CY2026). Fixed past
 * dates are used, so results do not depend on the day the tests run. Desktop and mobile share one in-memory server, so each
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
  await expect(v.testId("estimate-refusal")).toHaveAttribute("data-reason", "needs_start");
  await expect(page.getByTestId("synthetic-rates-banner")).toHaveCount(0);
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
  await expect(cards.nth(0)).toContainText("CY2026-V1");
  await expect(cards.nth(0)).toContainText("In force in this period");
  await expect(cards.nth(0).getByTestId("charges-before-taxes")).toHaveText("Rs 4,336.50");
  await expect(cards.nth(1)).toContainText("CY2026-V2");
  await expect(cards.nth(1).getByTestId("charges-before-taxes")).toHaveText("Rs 4,936.50");

  // December 2026: one version, sales tax as a separate line, what is not included, the source and the date checked.
  await addReading(page, connectionId, "2026-11-25T10:00", "2150");
  await page.goto(`/connections/${connectionId}/estimate?startDate=2026-11-01&startTotal=2000`);
  await v.label("Next reading date").fill("2026-12-01");
  await v.button("Show estimate").click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByTestId("charges-before-taxes")).toHaveText("Rs 5,544.72");
  await expect(cards.first()).toContainText("Estimated charges before taxes");
  await expect(cards.first()).toContainText("Fuel charges adjustment (FFCA-2026-12)");
  await expect(cards.first()).toContainText("Quarterly tariff adjustment (QTA-Q3-CY2026)");
  await expect(cards.first().getByTestId("sales-tax-line")).toContainText("Rs 998.05");
  await expect(cards.first().getByTestId("estimate-source")).toContainText("Rates last checked");
  await expect(cards.first().getByTestId("estimate-source")).toContainText("NEPRA decision on the Federal Government motion");
  await expect(cards.first().getByTestId("synthetic-badge")).toHaveCount(0);
  const notIncluded = v.testId("not-included");
  for (const item of ["Electricity duty", "PTV fee", "Debt service surcharge", "Further tax"]) {
    await expect(notIncluded).toContainText(item);
  }
  // The confirmed date is saved for this cycle (P3-10): the page keeps it without a date in the address.
  await expect(page).not.toHaveURL(/nextReadingDate=/);
  await expect(v.testId("next-date-saved")).toContainText("Saved for this cycle");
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
  await expect(page.getByTestId("synthetic-rates-banner")).toHaveCount(0);
  // The cycle starts at the last demo bill's printed reading, and the demo readings after it are higher.
  await expect(v.testId("cycle-summary")).toContainText("Present reading on your");
  await expect(page.getByText(/do not agree/).filter({ visible: true })).toHaveCount(0);
  // Desktop and mobile share the server, so the date may already be saved from the other project's run.
  await v.button(/Show estimate|Update estimate/).click();
  // The demo seed follows the real date, so the result depends on the run date: an estimate while an approved
  // tariff covers the cycle, or the "no approved tariff" refusal after it. Never a reading conflict.
  await expect(v.testId("estimate-result").or(v.testId("estimate-refusal"))).toBeVisible();
  await expect(v.testId("estimate-refusal").filter({ hasText: /do not agree/ })).toHaveCount(0);
  // P3-10: once saved, the dashboard shows the forecast for this cycle (when enough days are measured).
  if (await v.testId("next-date-saved").count()) {
    await page.goto("/dashboard");
    await expect(page.getByTestId("dashboard-forecast").or(page.getByText(/units so far/)).first()).toBeVisible();
    await expect(page.getByText(/Confirm your next reading date/)).toHaveCount(0);
  }
});

test("tariffs page is read-only reference with approved rates, sources, approval and exemptions", async ({ page }) => {
  await signIn(page);
  await page.goto("/tariffs");
  const v = visible(page);
  await expect(page.getByTestId("synthetic-rates-banner")).toHaveCount(0);
  const versions = v.testId("tariff-version");
  await expect(versions.filter({ hasText: "CY2026-V2" }).first()).toContainText("Exact start unknown");
  await expect(versions.first().getByTestId("tariff-approval")).toContainText("approved by owner via prompt, verified by agent");
  await expect(page.locator(`a[href^="https://nepra.org.pk/"]`).first()).toBeAttached();
  await expect(v.testId("adjustment-unconfirmed").first()).toContainText("lifeline consumers");
  await expect(page.getByText(/SYNTHETIC|V3/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /save|edit|delete/i }).filter({ visible: true })).toHaveCount(0);
  await page.getByRole("link", { name: "TESCO" }).filter({ visible: true }).click();
  await expect(page.getByText(/Not applied for TESCO/).filter({ visible: true })).toBeVisible();
});
