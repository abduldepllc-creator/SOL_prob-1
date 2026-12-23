import { expect, test } from "@playwright/test";

import { signIn } from "./helpers";

/** Meter readings and the usage timeline, on the demo "Home" connection. */

/**
 * Desktop and mobile share one in-memory server, and a meter cannot have two
 * readings at the same minute. Desktop reads 10 minutes in the past, mobile
 * at the current minute, so the two runs never collide (mobile runs later).
 */
function readAtForProject(): string {
  const offsetMinutes = test.info().project.name === "mobile-chromium" ? 0 : 10;
  const karachi = Date.now() + 5 * 3_600_000 - offsetMinutes * 60_000; // Asia/Karachi is UTC+5, no DST
  return new Date(karachi).toISOString().slice(0, 16);
}

test("submit a reading, resolve a lower-than-previous value, and correct it", async ({ page }) => {
  await signIn(page);
  await page.goto("/readings");
  const rows = page.getByTestId("reading-row").filter({ visible: true });
  await expect(rows.first()).toBeVisible();
  const latest = Number((await rows.first().locator("p.numeric").innerText()).replace(/[^0-9.]/g, ""));
  expect(latest).toBeGreaterThan(0);

  const form = page.getByRole("form", { name: "Add reading" }).filter({ visible: true });
  const value = form.getByLabel("Meter reading (kWh)");
  await form.getByLabel("Date and time of the reading").fill(readAtForProject());

  // Lower than the previous reading: normal saving is blocked and the user chooses what happened.
  await value.fill(String(latest - 100));
  await form.getByRole("button", { name: "Save reading" }).click();
  await expect(form.getByText(/lower than the previous reading/)).toBeVisible();
  await expect(form.getByRole("link", { name: "The meter was replaced" })).toBeVisible();
  await form.getByRole("button", { name: "I made a typo" }).click();
  await expect(value).toBeFocused();

  await value.fill(String(latest + 12));
  await form.getByRole("button", { name: "Save reading" }).click();
  await expect(page.getByText(/Reading saved\./).first()).toBeVisible();
  await expect(rows.first()).toContainText(String(latest + 12));

  // Correct it: a new entry supersedes the original, which stays visible.
  await rows.first().getByRole("button", { name: "Correct" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Meter reading (kWh)").fill(String(latest + 15));
  await dialog.getByLabel("Why are you correcting it?").fill("Typed the last digit wrong");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText(/Correction saved/).first()).toBeVisible();
  await expect(rows.first()).toContainText(String(latest + 15));
  await expect(rows.first()).toContainText("Correction");
  await expect(rows.nth(1)).toContainText("Replaced by a correction");
});

test("view the usage timeline with chart periods, events and an accessible table", async ({ page }) => {
  await signIn(page);
  await page.goto("/connections");
  await page.locator('a[href^="/connections/"]').filter({ hasText: "Home", visible: true }).first().click();
  await page.getByRole("link", { name: /timeline/i }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/timeline/);

  await expect(page.getByRole("heading", { name: /Home/ }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Estimated units per week, last 12 weeks").filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Monthly" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/view=month/);
  await expect(page.getByText("Estimated units per month, last 12 months").filter({ visible: true }).first()).toBeVisible();

  // The accessible equivalent of the chart.
  await page.getByText("View as table").filter({ visible: true }).click();
  await expect(page.getByRole("table").filter({ visible: true }).first()).toBeVisible();

  const events = page.getByRole("list", { name: "Timeline events" }).filter({ visible: true });
  await expect(events.getByText("Meter installed").first()).toBeVisible();
  await expect(events.getByText(/No readings for \d+ days/).first()).toBeVisible();
  await expect(events.getByText(/Bill for/).first()).toBeVisible();
});
