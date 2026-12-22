import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Alerts" };

export default function Page() {
  return (
    <ComingSoon
      href="/alerts"
      highlights={[
        "Meter-reading reminders.",
        "Budget and consumption increase warnings.",
        "Bill due-date reminders and forecast updates.",
      ]}
    />
  );
}
