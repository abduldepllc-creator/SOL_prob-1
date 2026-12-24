import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { chooseOption, NEIGHBOUR, signIn } from "./helpers";

/**
 * Forecast and unit budget, with the owner-approved real rates the mock
 * adapter serves by default (LESCO CY2026-V2, FFCA-2026-12, QTA-Q3-CY2026 for
 * the December 2026 billing month). Fixed past dates, so the figures do not
 * depend on the day the tests run. Desktop and
 * mobile share one in-memory server, so each project creates its own
 * connection.
 */

const PROJECT = {
  "desktop-chromium": { nickname: "E2E Forecast Desk", reference: "05 44444 5555111 U" },
  "mobile-chromium": { nickname: "E2E Forecast Phone", reference: "05 44444 5555222 U" },
} as const;
const project = () => PROJECT[test.info().project.name as keyof typeof PROJECT] ?? PROJECT["desktop-chromium"];
const HOME = "e0000000-0000-4000-8000-000000000001";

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
  const connectionId = page.url().match(/connections\/([0-9a-f-]{36})/)![1];
  await page.goto(`/connections/${connectionId}/edit`);
  await page.getByLabel("Residential status on your bill").filter({ visible: true }).selectOption({ label: "Unprotected (non-protected)" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`/connections/${connectionId}$`));
  return connectionId;
}

// Cycle start entered by the user (no bill): 24 Nov 2026 at 1000; next reading date 24 Dec 2026.
const cycle = (path: string, id: string) => `${path}?connection=${id}&startDate=2026-11-24&startTotal=1000&nextReadingDate=2026-12-24`;

test("forecast and unit budget: no data, too little data, a slab crossing, an exceeded budget", async ({ page }) => {
  await signIn(page);
  const id = await createConnection(page);
  const v = visible(page);

  // Navigation: both destinations are live.
  await page.goto("/forecast");
  await expect(page.getByText("Coming in a future phase")).toHaveCount(0);

  // No reading in the cycle: no forecast, and the reading that is needed.
  await page.goto(cycle("/forecast", id));
  await expect(v.testId("forecast-insufficient")).toHaveAttribute("data-reason", "no_reading");
  await expect(page.getByTestId("synthetic-rates-banner")).toHaveCount(0);
  await expect(v.testId("forecast-reading-needed")).toHaveText("on or after 1 Dec 2026");

  // Three days measured, no earlier usage: still too little data.
  await addReading(page, id, "2026-11-27T09:00", "1030");
  await page.goto(cycle("/forecast", id));
  await expect(v.testId("forecast-insufficient")).toHaveAttribute("data-reason", "too_few_days");
  await expect(v.testId("forecast-insufficient")).toContainText("at least 7 days are needed");
  await expect(v.testId("forecast-units")).toHaveCount(0);

  // Fourteen days (98 units): units first, then charges for each figure.
  await addReading(page, id, "2026-12-08T09:00", "1098");
  await page.goto(cycle("/forecast", id));
  await expect(v.testId("forecast-low")).toHaveText("174");
  await expect(v.testId("forecast-likely")).toHaveText("210");
  await expect(v.testId("forecast-high")).toHaveText("246");
  await expect(v.testId("forecast-confidence")).toContainText("confidence");
  await expect(v.testId("forecast-warnings")).toContainText("The next slab starts above 200 units");
  const charges = v.testId("forecast-charges");
  await expect(charges).toContainText("Estimated charges before taxes");
  await expect(charges.getByTestId("forecast-charge-low")).toContainText("Rs 6,335.88");
  await expect(charges.getByTestId("forecast-charge-likely")).toContainText("Rs 8,502.51");
  await expect(charges.getByTestId("forecast-charge-high")).toContainText("Rs 9,840.08");
  await expect(v.testId("not-included")).toContainText("Electricity duty");
  await expect(v.testId("forecast-method")).toContainText("synthetic households only");
  await expect(page.getByText(/your next bill/i).filter({ visible: true })).toHaveCount(0);

  // The cycle has no bill (start typed by the user): confirming the date saves it with the typed start, so the
  // forecast works with nothing in the address, which is what the dashboard uses.
  await v.button("Update forecast").click();
  await expect(page).not.toHaveURL(/nextReadingDate=/);
  await expect(v.testId("next-date-saved")).toContainText("Saved for this cycle");
  await page.goto(`/forecast?connection=${id}`);
  await expect(v.testId("forecast-likely")).toHaveText("210");
  await expect(v.testId("next-date-saved")).toBeVisible();

  // Unit budget: already exceeded (80 units with 98 used).
  await page.goto(cycle("/budget", id));
  await v.label("Units per billing cycle").fill("80");
  await v.button("Set budget").click();
  await expect(v.testId("budget-status")).toHaveAttribute("data-state", "exceeded");
  await expect(v.testId("budget-detail")).toContainText("That happens");
  await expect(v.testId("budget-target")).toContainText("174 units");

  // Changed to 230: likely within, could go over; the daily units to stay within.
  await v.label("Units per billing cycle").fill("230");
  await v.button("Change budget").click();
  await expect(v.testId("budget-status")).toHaveAttribute("data-state", "may_go_over");
  await expect(v.testId("budget-used")).toHaveText("98 units");
  await expect(v.testId("budget-days-left")).toHaveText("16");
  await expect(v.testId("budget-daily")).toHaveText("8.3 a day");
  await expect(v.testId("budget-forecast")).toContainText("Low 174 · likely 210 · high 246 units, against 230.");
  await expect(page.getByText(/Rs\s/).filter({ visible: true })).toHaveCount(0);

  // Removed: the form offers a new budget.
  await v.button("Remove budget").click();
  await expect(page.getByText("Set a unit budget").filter({ visible: true })).toBeVisible();
  await expect(v.testId("budget-status")).toHaveCount(0);
});

test("another user's connection is not found on the forecast and budget pages", async ({ page }) => {
  await signIn(page, NEIGHBOUR);
  for (const path of ["/forecast", "/budget"]) {
    await page.goto(`${path}?connection=${HOME}`);
    await expect(page.getByText("We couldn't find that page").first()).toBeVisible();
    await expect(page.getByText("Home (Demo)")).toHaveCount(0);
  }
});
