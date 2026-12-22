import { expect, test } from "@playwright/test";

import { chooseOption, NEIGHBOUR, signIn } from "./helpers";

// Note: with Cache Components, recently visited routes stay mounted but hidden
// (React <Activity>), so text queries that may match those use { visible: true }.

test("create, view, edit, deactivate and delete a connection", async ({ page }) => {
  await signIn(page);
  await page.goto("/connections/new");

  // Client-side validation runs before anything is sent.
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByText('Give this connection a nickname, e.g. "Home".')).toBeVisible();
  await expect(page.getByText("Select your electricity provider.")).toBeVisible();

  await page.getByLabel("Nickname").fill("E2E Shop");
  await chooseOption(page, "Electricity provider", /FESCO/);
  await page.getByLabel("Reference / consumer number").fill("05 11111 2222333 U");
  await chooseOption(page, "Tariff category", "Commercial");
  await chooseOption(page, "Meter type", "Three-phase");
  await page.getByLabel("Sanctioned load (kW)").fill("7.5");
  await page.getByRole("button", { name: "Add connection" }).click();

  // Detail page with masked reference number.
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Shop");
  await expect(page.getByText("•••• •••• 333U").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("7.5 kW")).toBeVisible();
  await expect(page.getByText("2222333")).toHaveCount(0);

  // Duplicate reference numbers are rejected for the same user.
  await page.goto("/connections/new");
  await page.getByLabel("Nickname").fill("Duplicate");
  await chooseOption(page, "Electricity provider", /FESCO/);
  await page.getByLabel("Reference / consumer number").fill("0511111-2222333u");
  await chooseOption(page, "Tariff category", "Commercial");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByText("You have already added a connection with this reference number.")).toBeVisible();

  // Edit keeps the encrypted reference number when left blank.
  await page.goto("/connections");
  await page.getByRole("link", { name: "E2E Shop" }).click();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Nickname").fill("E2E Shop Renamed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Shop Renamed");
  await expect(page.getByText("•••• •••• 333U").filter({ visible: true })).toBeVisible();

  // Deactivate / activate.
  await page.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("heading", { level: 1 }).getByText("Inactive")).toBeVisible();
  await page.getByRole("button", { name: "Activate" }).click();
  await expect(page.getByRole("heading", { level: 1 }).getByText("Active")).toBeVisible();

  // Delete.
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete connection" }).click();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(page.getByRole("link", { name: "E2E Shop Renamed" })).toHaveCount(0);
});

test("users cannot see or open each other's connections", async ({ page }) => {
  await signIn(page, NEIGHBOUR);
  await page.goto("/connections");
  await expect(page.getByRole("link", { name: "Neighbour flat (Demo)" })).toBeVisible();
  await expect(page.getByText("Home (Demo)")).toHaveCount(0);

  // Direct URL to the primary demo user's connection is a 404 for the neighbour.
  await page.goto("/connections/e0000000-0000-4000-8000-000000000001");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
  await page.goto("/connections/e0000000-0000-4000-8000-000000000001/edit");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
