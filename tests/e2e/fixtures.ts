import { expect, test as base } from "@playwright/test";

/**
 * Every end-to-end test starts from fresh demo data: before each test, the in-memory mock database is put back to
 * the demo seed (POST /api/test/reset, which answers only on the test server: in-memory mock data, E2E_TEST_RESET=1,
 * not production). So test order, and the desktop and phone projects sharing one server, never matter.
 */
export const test = base.extend<{ freshDemoData: void }>({
  freshDemoData: [
    async ({ request }, use) => {
      const response = await request.post("/api/test/reset");
      expect(response.status(), "the test server must allow the demo data reset").toBe(200);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
