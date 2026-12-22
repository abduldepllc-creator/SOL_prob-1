import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Forecast" };

export default function Page() {
  return (
    <ComingSoon
      href="/forecast"
      highlights={[
        "See expected end-of-cycle units with low, expected and high estimates.",
        "Get a bill range only when verified tariff rules are available.",
        "Every estimate shows its assumptions and confidence level.",
      ]}
    />
  );
}
