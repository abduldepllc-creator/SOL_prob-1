import { Suspense } from "react";

import { MemoryModeNotice } from "@/components/feedback/memory-mode-notice";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";

/**
 * Authenticated application shell. The navigation is static and prerenders;
 * everything that depends on the session (user menu, page data) streams in
 * behind Suspense and re-verifies the session on the server.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        Skip to content
      </a>
      <Suspense>
        <AppSidebar />
      </Suspense>
      <div className="lg:ps-64">
        <AppHeader />
        <main id="main-content" className="mx-auto w-full max-w-7xl 2xl:max-w-[96rem] min-[2200px]:max-w-[110rem] px-4 pt-6 pb-16 sm:px-6 lg:px-8 lg:pt-8">
          <Suspense>
            <MemoryModeNotice />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}
