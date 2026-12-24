import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { NEIGHBOUR, signIn } from "./helpers";

/**
 * In-app alerts: a bill due soon shows on the alerts page under its connection's name, with a count on the menu;
 * dismissing it removes it and lowers the count; another user never sees it. Dates are worked out in Asia/Karachi.
 * Each test starts from fresh demo data.
 */

const karachiDay = (offsetDays: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );

const isMobile = () => test.info().project.name === "mobile-chromium";

/** The count shown on the menu: the sidebar on desktop, the menu button on a phone. 0 when no count is shown. */
async function menuCount(page: Page): Promise<number> {
  const badge = page.getByTestId(isMobile() ? "menu-alert-count" : "nav-alert-count").filter({ visible: true });
  if ((await badge.count()) === 0) return 0;
  return Number((await badge.first().innerText()).replace(/\D/g, ""));
}

async function addBillDueInTwoDays(page: Page) {
  await page.goto("/bills/new");
  const visible = (label: string | RegExp) => page.getByLabel(label, { exact: true }).filter({ visible: true });
  await page.getByRole("button", { name: "Enter bill details" }).filter({ visible: true }).click();
  await visible("Connection").selectOption({ label: "Home (Demo)" });
  await visible("Billing month").fill(karachiDay(0).slice(0, 7));
  await visible(/^Due date/).fill(karachiDay(2));
  await visible("Amount payable within due date (Rs)").fill("5,000");
  await visible(/^Amount after due date \(Rs\)/).fill("6,500");
  await page.getByRole("button", { name: "Save bill" }).filter({ visible: true }).click();
  const anyway = page.getByRole("button", { name: "Save anyway" }).filter({ visible: true });
  await expect(page.getByText("Some values don't add up").or(page.getByText("Entered manually"))).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(page).toHaveURL(/\/bills\/[0-9a-f-]{36}$/);
}

test("a bill due in two days shows under the connection's name, with a count on the menu; dismissing it lowers the count", async ({ page }) => {
  await signIn(page);
  await addBillDueInTwoDays(page);

  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Alerts", level: 1 })).toBeVisible();
  const home = page.getByTestId("alert-group").filter({ has: page.getByTestId("alert-group-name").getByText("Home (Demo)", { exact: true }) });
  const alert = home.getByTestId("alert").filter({ hasText: "Bill due in 2 days" });
  await expect(alert).toHaveCount(1);
  await expect(alert.getByTestId("alert-what")).toContainText("(Rs 5,000 within the due date)");
  await expect(alert.getByTestId("alert-why")).toContainText("the bill shows Rs 6,500 after the due date");
  await expect(alert.getByTestId("alert-next")).toHaveText("Open the bill");
  await expect(page.getByText(/unpaid/i)).toHaveCount(0);

  const shown = await page.getByTestId("alert").count();
  await expect.poll(() => menuCount(page)).toBe(shown);

  await alert.getByTestId("alert-dismiss").click();
  await expect(home.getByTestId("alert").filter({ hasText: "Bill due in 2 days" })).toHaveCount(0);
  await expect.poll(() => menuCount(page)).toBe(shown - 1);

  // Opening the page again does not bring it back: one alert per event.
  await page.reload();
  await expect(page.getByTestId("alert").filter({ hasText: "Bill due in 2 days" })).toHaveCount(0);
  await expect(page.getByTestId("alerts-footnote")).toContainText("Pakistan time");
});

test("another user never sees these alerts, and with nothing to show the page says so", async ({ page }) => {
  await signIn(page);
  await addBillDueInTwoDays(page);
  await page.context().clearCookies();

  await signIn(page, NEIGHBOUR);
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Alerts", level: 1 })).toBeVisible();
  await expect(page.getByText("Home (Demo)")).toHaveCount(0);
  await expect(page.getByText("Bill due in 2 days")).toHaveCount(0);
  await expect(page.getByTestId("alerts-empty")).toContainText("No alerts right now");
  await expect.poll(() => menuCount(page)).toBe(0);
});

test("the alerts link sits in the menu and the dashboard points to the alerts", async ({ page }) => {
  await signIn(page);
  await addBillDueInTwoDays(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Open alerts" })).toBeVisible();
  if (isMobile()) await page.getByRole("button", { name: /Open navigation menu/ }).click();
  await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /Alerts/ }).click();
  await expect(page).toHaveURL(/\/alerts$/);
  await expect(page.getByTestId("alert").filter({ hasText: "Bill due in 2 days" })).toHaveCount(1);
});
