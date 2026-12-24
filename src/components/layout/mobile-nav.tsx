"use client";

import { Menu } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

import { SidebarBody } from "./sidebar-body";

export function MobileNav({ alertCount = null }: { alertCount?: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative lg:hidden"
          aria-label={alertCount ? `Open navigation menu (${alertCount} ${alertCount === 1 ? "alert" : "alerts"})` : "Open navigation menu"}
        >
          <Menu className="size-5" />
          {alertCount ? (
            <span
              className="numeric absolute -end-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[0.625rem] leading-4 font-semibold text-primary-foreground"
              data-testid="menu-alert-count"
              aria-hidden="true"
            >
              {alertCount > 99 ? "99+" : alertCount}
            </span>
          ) : null}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-foreground"
      >
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <SheetDescription className="sr-only">Main BijliWise navigation</SheetDescription>
        <SidebarBody onNavigate={() => setOpen(false)} alertCount={alertCount} />
      </SheetContent>
    </Sheet>
  );
}
