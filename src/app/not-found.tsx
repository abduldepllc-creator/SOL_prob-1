import { Compass } from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { EmptyState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-8 px-5">
      <Logo />
      <EmptyState
        icon={Compass}
        title="We couldn't find that page"
        description="It may have been moved or deleted, or you may not have access to it."
        action={
          <Button asChild>
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        }
        className="w-full"
      />
    </main>
  );
}
