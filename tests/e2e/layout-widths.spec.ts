import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

/**
 * Every page fits the screen, from a small phone to a very wide monitor: nothing makes the page scroll sideways.
 * Wide tables and charts may scroll inside their own box; that is allowed. Desktop project only (it sets the width).
 */

const HOME = "e0000000-0000-4000-8000-000000000001";
const WIDTHS = [320, 1024, 2560];

/** Elements that stick out past the right edge of the screen, outside any box that scrolls or clips them. */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const clipped = (el: Element) => {
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(a).overflowX)) return true;
      }
      return false;
    };
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 1 && !clipped(el)) out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`);
    }
    return { scrollWidth: document.documentElement.scrollWidth, width: vw, elements: out.slice(0, 5) };
  });
}

async function expectFits(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const r = await overflow(page);
  expect(r.elements, `${path} at ${r.width}px sticks out: ${r.elements.join(", ")}`).toEqual([]);
  expect(r.scrollWidth, `${path} at ${r.width}px scrolls sideways`).toBeLessThanOrEqual(r.width + 1);
}

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop-chromium", "sets its own screen widths");
});

for (const width of WIDTHS) {
  test(`signed-in pages fit a ${width}px screen`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    await page.goto("/bills");
    const bill = await page
      .locator('a[href^="/bills/"]')
      .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? "").find((h) => /^\/bills\/[0-9a-f-]{36}$/.test(h)));
    const pages = [
      "/dashboard",
      "/connections",
      "/connections/new",
      `/connections/${HOME}`,
      `/connections/${HOME}/edit`,
      `/connections/${HOME}/timeline`,
      `/connections/${HOME}/estimate`,
      `/connections/${HOME}/meter/replace`,
      `/connections/${HOME}/meter/correct`,
      "/readings",
      "/bills",
      "/bills/new",
      `${bill}`,
      `${bill}/edit`,
      "/forecast",
      "/budget",
      `/simulator?connection=${HOME}&go=1&quantity=1&watts=1500&hours=8&days=30&quantity2=1&watts2=1500&hours2=4&days2=30`,
      "/investigator",
      "/alerts",
      "/tariffs",
      "/settings",
    ];
    expect(bill).toBeTruthy();
    for (const path of pages) await expectFits(page, path);
  });

  test(`public pages fit a ${width}px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/login"]) await expectFits(page, path);
  });
}
