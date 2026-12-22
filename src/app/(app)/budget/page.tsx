import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Budget coach" };

export default function Page() {
  return (
    <ComingSoon
      href="/budget"
      highlights={[
        "Set a monthly electricity budget for each connection.",
        "Get a suggested daily unit allowance.",
        "Receive a clear warning if you are heading over budget.",
      ]}
    />
  );
}
