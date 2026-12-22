import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Meter readings" };

export default function Page() {
  return (
    <ComingSoon
      href="/readings"
      highlights={[
        "Record meter readings with the date, time and an optional photo.",
        "See units used and your daily average between readings.",
        "Spot unusual jumps and missing readings in your consumption timeline.",
      ]}
    />
  );
}
