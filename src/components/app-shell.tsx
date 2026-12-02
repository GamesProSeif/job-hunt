"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { ActivityIcon, BarChart3Icon, BriefcaseIcon, FileTextIcon, MonitorIcon, MoonIcon, SearchIcon, SettingsIcon, SunIcon, SunriseIcon, UserRoundIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { RunsBadge } from "@/components/runs-badge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Today", icon: SunriseIcon },
  { href: "/applications", label: "Applications", icon: BriefcaseIcon },
  { href: "/leads", label: "Leads", icon: SearchIcon },
  { href: "/runs", label: "Runs", icon: ActivityIcon },
  { href: "/profile", label: "Master profile", icon: UserRoundIcon },
  { href: "/cv", label: "CV versions", icon: FileTextIcon },
  { href: "/dashboard", label: "Stats", icon: BarChart3Icon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
] as const;

/** The product's mark: a CV page with its corner folded, in the one hue. */
function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0 text-hue" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6M9 15.5h6M9 19h3.5" strokeLinecap="round" />
    </svg>
  );
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** The nav links; `pathname` marks the current one, and null marks none. On a phone, following a link closes the sheet. */
function NavLinks({ pathname }: { pathname: string | null }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <SidebarMenuItem key={href}>
            <SidebarMenuButton
              render={<Link href={href} aria-current={active ? "page" : undefined} onClick={() => isMobile && setOpenMobile(false)} />}
              isActive={active}
              tooltip={label}
              className={cn(!active && "text-muted-foreground")}
            >
              <Icon strokeWidth={1.6} aria-hidden="true" />
              <span>{label}</span>
              {href === "/runs" && <RunsBadge />}
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function ActiveNavLinks() {
  return <NavLinks pathname={usePathname()} />;
}

/**
 * The nav with the current page marked. Reading the URL suspends while prerendering a route whose params are only known
 * at request time (/applications/[id]), so only this part waits; meanwhile the same links show with none marked.
 */
function NavList() {
  return (
    <Suspense fallback={<NavLinks pathname={null} />}>
      <ActiveNavLinks />
    </Suspense>
  );
}

/** The current screen's name, in the top bar. */
function CurrentScreenName() {
  const pathname = usePathname();
  return <span className="truncate text-sm font-medium">{NAV.find(({ href }) => isActive(pathname, href))?.label}</span>;
}

const subscribeNothing = () => () => {};

const THEMES = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
] as const;

/**
 * Light, dark or follow the system: a three-way switch that shows the current choice, or while the sidebar is collapsed
 * to icons, one button that steps through them.
 */
function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known in the browser; render no selection on the server.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const current = THEMES.find(({ value }) => mounted && theme === value) ?? THEMES[2];
  const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
  return (
    <>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-0.5 rounded-full bg-muted p-0.5 group-data-[collapsible=icon]:hidden">
        {THEMES.map(({ value, label, icon: Icon }) => {
          const checked = mounted && theme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={checked}
              title={label}
              onClick={() => setTheme(value)}
              className={cn(
                "flex h-9 items-center justify-center gap-1 rounded-full text-xs transition-colors md:h-7",
                checked ? "bg-raised text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
        <SidebarMenuItem>
          <SidebarMenuButton tooltip={`Theme: ${current.label} (switch to ${next.label.toLowerCase()})`} onClick={() => setTheme(next.value)}>
            <current.icon strokeWidth={1.6} aria-hidden="true" />
            <span>Theme: {current.label}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex min-w-0 items-center gap-2 rounded-md px-1.5">
      <Mark />
      <span className="truncate text-[15px] font-semibold tracking-tight">Job Hunt</span>
    </Link>
  );
}

/** The sidebar's open state is kept in this cookie (the one `SidebarProvider` uses), so it survives reloads. */
const SIDEBAR_COOKIE = "sidebar_state";
const sidebarListeners = new Set<() => void>();

function subscribeSidebarCookie(listener: () => void) {
  sidebarListeners.add(listener);
  return () => sidebarListeners.delete(listener);
}

function sidebarCookieOpen(): boolean {
  return !document.cookie.split("; ").includes(`${SIDEBAR_COOKIE}=false`);
}

/**
 * Whether the desktop sidebar is open, restored from its cookie. It is read in the browser rather than in the root
 * layout, because reading cookies there would keep every route from being prerendered; the server renders it open.
 */
function useSidebarOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(subscribeSidebarCookie, sidebarCookieOpen, () => true);
  const setOpen = (next: boolean) => {
    // The provider writes the same cookie too, but only after calling this, so write it first and re-read it.
    document.cookie = `${SIDEBAR_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 7}`;
    sidebarListeners.forEach((listener) => listener());
  };
  return [open, setOpen];
}

/**
 * The app's frame: a collapsible sidebar with the mark, the nav and the theme switch, and the page beside it. On the
 * desktop the sidebar collapses to icons (its button, the rail, or Ctrl/Cmd+B); below 768px it opens as a sheet from
 * the top bar's menu button.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, onOpenChange] = useSidebarOpen();
  return (
    <TooltipProvider>
      <SidebarProvider open={open} onOpenChange={onOpenChange}>
        <a href="#main" className="sr-only z-50 rounded-full bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>

        <Sidebar collapsible="icon">
          <SidebarHeader className="flex-row items-center justify-between gap-2 pt-4">
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <Brand />
            </div>
            <SidebarTrigger className="max-md:hidden" />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <nav aria-label="Main">
                  <NavList />
                </nav>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="pb-4">
            <ThemeSwitch />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-background px-2 md:hidden">
            <SidebarTrigger className="size-11" />
            <Suspense fallback={null}>
              <CurrentScreenName />
            </Suspense>
          </header>
          <div id="main" className="min-w-0 flex-1 px-5 pt-6 pb-12 md:px-8 md:pt-9 lg:px-10">
            {/* Pages with a wide layout (the editors) opt out of the reading width. */}
            <div className="mx-auto w-full max-w-[1200px] has-data-[layout=wide]:max-w-[96rem]">{children}</div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

/** A screen's title row: the noun title, an optional line about the data, and the screen's real actions. */
export function PageHeader({ title, children, actions }: { title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
