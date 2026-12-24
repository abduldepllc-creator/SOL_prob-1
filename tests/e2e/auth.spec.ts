import { expect, test } from "./fixtures";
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

test("dashboard shows usage calculated from readings, labelled as estimated", async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(/Weekly usage/).first()).toBeVisible();
  await expect(page.getByText("Estimated", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Estimated weekly electricity usage/ }).first()).toBeVisible();
  // The bill estimate card links to the estimate screen; rupee budgets stay off and say so.
  await expect(page.getByTestId("dashboard-estimate-link")).toBeVisible();
  await expect(page.getByText(/Rupee budgets stay off until every charge is confirmed/)).toBeVisible();
});

test("every menu destination is live: none says coming soon", async ({ page }) => {
  await signIn(page);
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Alerts", level: 1 })).toBeVisible();
  await expect(page.getByText("Coming in a future phase")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Soon", { exact: true })).toHaveCount(0);
});
