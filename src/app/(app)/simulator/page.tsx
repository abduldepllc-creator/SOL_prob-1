import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Energy simulator" };

export default function Page() {
  return (
    <ComingSoon
      href="/simulator"
      highlights={[
        "List your appliances with wattage, quantity and daily hours.",
        "Estimate their monthly consumption.",
        "Try what-if scenarios such as running the AC for fewer hours.",
      ]}
    />
  );
}
