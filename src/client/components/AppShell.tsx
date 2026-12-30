import { useRouterState } from "@tanstack/react-router";
import { ChevronLeft, Menu } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ThemePreferenceRadio } from "@/client/components/ThemePreferenceMenuItems";
import { Button } from "@/client/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/client/components/ui/sheet";

/**
 * The frame every page sits in: a bar with the way back to the Gateway and
 * the theme pick, then one scrolling column. The document itself doesn't
 * scroll (src/client/styles/app.css); the column does. A page starts with a
 * `PageHeader`. An app with more than one page puts its tabs or links in
 * `nav`. A `sidebar` sits left of the column on wide screens and in a sheet
 * on a phone.
 */
export function AppShell({
  nav,
  sidebar,
  children,
}: {
  nav?: ReactNode;
  sidebar?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => setOpen(false), [pathname]);
  // From the root route's loader (src/serverFunctions/gateway.ts).
  const gatewayUrl = useRouterState({
    select: (state) => {
      const root = state.matches[0]?.loaderData;
      return root && "gatewayUrl" in root ? root.gatewayUrl : null;
    },
  });
  return (
    <div className="flex h-dvh flex-col">
      <header className="shrink-0 border-b border-border">
        <div
          className={`${sidebar ? "px-4" : COLUMN} flex h-12 items-center justify-between gap-3`}
        >
          <div className="flex min-w-0 items-center gap-4">
            {sidebar ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="-mr-2 md:hidden"
                aria-label="Chats"
                data-testid="open-sidebar"
                onClick={() => setOpen(true)}
              >
                <Menu />
              </Button>
            ) : null}
            {gatewayUrl ? (
              <a
                href={gatewayUrl}
                className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronLeft className="size-4" aria-hidden />
                All apps
              </a>
            ) : null}
            {nav}
          </div>
          <ThemePreferenceRadio />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {sidebar ? (
          <aside className="hidden w-72 shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground md:flex">
            {sidebar}
          </aside>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto" data-scroll-root>
          <main className={`${COLUMN} space-y-10 pt-8 pb-24 md:pt-10`}>
            {children}
          </main>
        </div>
      </div>
      {sidebar ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="left"
            className="w-72 gap-0 bg-sidebar p-0 text-sidebar-foreground"
          >
            <SheetTitle className="sr-only">Chats</SheetTitle>
            {open ? sidebar : null}
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}

/** The column the bar and the page share. */
const COLUMN = "mx-auto w-full max-w-3xl px-4 md:px-10";
