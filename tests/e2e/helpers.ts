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

/**
 * Picks a file through the page's real file button. Retries the click until
 * the chooser opens: a click before React has hydrated does nothing.
 */
export async function chooseFile(page: Page, buttonName: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await expect(async () => {
    const chooser = page.waitForEvent("filechooser", { timeout: 2_000 });
    await page.getByRole("button", { name: buttonName, exact: true }).filter({ visible: true }).click();
    await (await chooser).setFiles(file);
  }).toPass({ timeout: 30_000 });
}
