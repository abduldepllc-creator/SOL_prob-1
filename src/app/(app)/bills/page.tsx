import type { Metadata } from "next";

import { ComingSoon } from "@/components/feedback/coming-soon";

export const metadata: Metadata = { title: "Bills" };

export default function Page() {
  return (
    <ComingSoon
      href="/bills"
      highlights={[
        "Upload bill photos or PDFs, or enter bills manually.",
        "Review and correct every extracted figure before it is saved.",
        "Keep a complete history of your official bills.",
      ]}
    />
  );
}
