import { NextResponse } from "next/server";

import { resetMockDataForTests } from "@/data";

/**
 * End-to-end tests only: resets the in-memory demo data so each test starts fresh. Answers 404 unless the server
 * runs the in-memory mock adapter with E2E_TEST_RESET=1 outside production (see resetMockDataForTests).
 */
export async function POST() {
  const reset = await resetMockDataForTests();
  if (!reset) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ reset: true });
}
