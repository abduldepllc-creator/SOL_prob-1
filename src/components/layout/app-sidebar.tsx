import { Suspense } from "react";

import { getAlertCount } from "@/modules/alerts/server";

import { SidebarBody } from "./sidebar-body";

async function SidebarWithCount() {
  return <SidebarBody alertCount={await getAlertCount()} />;
}

/**
 * Fixed sidebar on large screens. Mobile uses MobileNav (a slide-over sheet). The navigation prerenders; the alert
 * count on the menu streams in for the signed-in user.
 */
export function AppSidebar() {
  return (
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-sidebar-border bg-sidebar lg:block">
      <Suspense fallback={<SidebarBody />}>
        <SidebarWithCount />
      </Suspense>
    </aside>
  );
}
