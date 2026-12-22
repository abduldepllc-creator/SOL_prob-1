import { expect, type Page } from "@playwright/test";

export const DEMO = { email: "demo@bijliwise.test", password: "bijliwise-demo" };
export const NEIGHBOUR = { email: "neighbour@bijliwise.test", password: "bijliwise-demo" };

export async function signIn(page: Page, account = DEMO) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/**
 * Picks an option in a Radix Select identified by its label. Only visible
 * controls are considered: with Cache Components, previously visited routes
 * stay mounted but hidden (React <Activity>), each with its own unique ids.
 */
export async function chooseOption(page: Page, label: string, option: string | RegExp) {
  await page.getByLabel(label, { exact: true }).filter({ visible: true }).click();
  await page.getByRole("option", { name: option }).click();
}
