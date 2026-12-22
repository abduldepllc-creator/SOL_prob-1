import { expect, test } from "@playwright/test";

import { signIn } from "./helpers";

test("mobile navigation opens from the header and navigates", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const nav = page.getByRole("dialog").getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Connections" }).click();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(page.getByRole("heading", { name: "Connections", level: 1 })).toBeVisible();
  // Card layout is used on small screens.
  await expect(page.getByRole("link", { name: /Home \(Demo\)/ })).toBeVisible();
});
