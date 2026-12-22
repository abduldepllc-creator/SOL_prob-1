import { CalendarClock, LineChart, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { HOME_AFTER_LOGIN } from "@/config/routes";
import { siteConfig } from "@/config/site";
import { LoginForm } from "@/modules/auth/components/login-form";
import { getCurrentUser } from "@/modules/auth/server";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Sign in" };

const highlights = [
  { icon: LineChart, title: "Know your usage between bills", text: "Track meter readings and see daily consumption trends." },
  { icon: CalendarClock, title: "Predict before the bill arrives", text: "Expected units and bill ranges with clear assumptions." },
  { icon: ShieldCheck, title: "Private by design", text: "Reference numbers are encrypted; your data is yours alone." },
];

async function LoginPanel() {
  const user = await getCurrentUser();
  if (user) redirect(HOME_AFTER_LOGIN);
  return <LoginForm demoAccount={getServices().auth.getDemoAccountHint()} />;
}

function LoginPanelSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading sign-in form">
      <Skeleton className="h-4 w-16" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-40 -top-40 size-[520px] rounded-full bg-[radial-gradient(circle,oklch(0.56_0.11_178/0.35),transparent_65%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-48 -start-32 size-[480px] rounded-full bg-[radial-gradient(circle,oklch(0.8_0.16_78/0.18),transparent_65%)]"
        />
        <Link href="/" className="relative w-fit">
          <Logo tone="light" />
        </Link>
        <div className="relative mt-auto max-w-md space-y-8">
          <div className="space-y-3">
            <p className="text-sm font-semibold tracking-wider text-sidebar-primary uppercase">{siteConfig.tagline}</p>
            <h1 className="text-4xl leading-tight font-bold text-white">
              Electricity bills, without the monthly surprise.
            </h1>
            <p className="text-base text-sidebar-foreground/75">{siteConfig.promise}</p>
          </div>
          <ul className="space-y-5">
            {highlights.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sidebar-accent text-sidebar-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="space-y-0.5">
                  <span className="block font-semibold text-white">{title}</span>
                  <span className="block text-sm text-sidebar-foreground/70">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-6">
            <Link href="/" className="inline-block lg:hidden">
              <Logo />
            </Link>
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold">Welcome back</h2>
              <p className="text-sm text-muted-foreground">Sign in to your electricity dashboard.</p>
            </div>
          </div>
          <Suspense fallback={<LoginPanelSkeleton />}>
            <LoginPanel />
          </Suspense>
          <p className="text-center text-xs text-muted-foreground">
            BijliWise is independent and is not affiliated with any electricity provider.
          </p>
        </div>
      </section>
    </main>
  );
}
