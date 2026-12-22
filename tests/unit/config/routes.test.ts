import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ALL_NAV_ITEMS } from "@/config/navigation";
import { isProtectedPath, PROTECTED_PATH_PREFIXES } from "@/config/routes";

describe("route protection config", () => {
  it("covers every navigation destination", () => {
    expect([...PROTECTED_PATH_PREFIXES].sort()).toEqual(ALL_NAV_ITEMS.map((i) => i.href).sort());
  });

  it("covers every page folder in the authenticated route group", () => {
    const appGroup = join(__dirname, "..", "..", "..", "src", "app", "(app)");
    const folders = readdirSync(appGroup, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/${d.name}`);
    for (const folder of folders) expect(isProtectedPath(folder)).toBe(true);
  });

  it("matches nested paths but not look-alike prefixes", () => {
    expect(isProtectedPath("/connections/abc/edit")).toBe(true);
    expect(isProtectedPath("/connectionsx")).toBe(false);
    expect(isProtectedPath("/login")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
  });
});
