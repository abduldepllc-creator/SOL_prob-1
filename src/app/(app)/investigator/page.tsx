import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Bill investigator" };

export default function Page() {
  return (
    <ComingSoon
      href="/investigator"
      highlights={[
        "Compare your latest bill with previous bills and your own readings.",
        "See changes in units, billing days, adjustments and taxes.",
        "Get possible explanations, not accusations.",
      ]}
    />
  );
}
