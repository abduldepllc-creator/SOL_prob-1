import Link from "next/link";
import { Suspense } from "react";

import { LogoMark } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { getAlertCount } from "@/modules/alerts/server";
import { signOutAction } from "@/modules/auth/actions";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

import { MobileNav } from "./mobile-nav";
import { UserMenu } from "./user-menu";

async function SessionUserMenu() {
  const user = await requireUser();
  const services = getServices();
  const profile = await services.profiles.get(user.id);
  return (
    <UserMenu
      displayName={profile.ok ? profile.value.fullName : ""}
      email={user.email}
      isDemoSession={services.auth.getDemoAccountHint() !== null}
      signOutAction={signOutAction}
    />
  );
}

async function MobileNavWithCount() {
  return <MobileNav alertCount={await getAlertCount()} />;
}

export function AppHeader() {
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 w-full max-w-7xl 2xl:max-w-[96rem] min-[2200px]:max-w-[110rem] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Suspense fallback={<MobileNav />}>
          <MobileNavWithCount />
        </Suspense>
        <Link href="/dashboard" className="lg:hidden" aria-label="BijliWise home">
          <LogoMark className="size-7" />
        </Link>
        <div className="ms-auto flex items-center gap-2">
          <Suspense fallback={<Skeleton className="size-9 rounded-full sm:w-40" />}>
            <SessionUserMenu />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
