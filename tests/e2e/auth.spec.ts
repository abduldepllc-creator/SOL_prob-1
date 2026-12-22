import { expect, test } from "@playwright/test";

import { DEMO, signIn } from "./helpers";

test("protected pages redirect to login when signed out", async ({ page }) => {
  await page.goto("/connections");
  await expect(page).toHaveURL(/\/login$/);
});

test("shows validation and credential errors", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Enter your password.")).toBeVisible();

  await page.getByLabel("Email").fill(DEMO.email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("The email or password you entered is incorrect.")).toBeVisible();
});

test("one-click demo login, then sign out", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue with demo account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Demo");

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("dashboard labels demonstration figures", async ({ page }) => {
  await signIn(page);
  await expect(page.getByText("You're viewing demonstration figures")).toBeVisible();
  await expect(page.getByText("Illustrative", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Daily consumption" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Illustrative daily consumption/ })).toBeVisible();
  await expect(page.getByText("Not an official bill.", { exact: false })).toBeVisible();
});

test("future destinations show a coming-soon state", async ({ page }) => {
  await signIn(page);
  await page.goto("/forecast");
  await expect(page.getByText("Coming in a future phase")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Forecast", level: 1 })).toBeVisible();
});
