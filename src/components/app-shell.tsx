"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { BarChart3Icon, BriefcaseIcon, FileTextIcon, MenuIcon, UserRoundIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon, SunriseIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Today", icon: SunriseIcon },
  { href: "/applications", label: "Applications", icon: BriefcaseIcon },
  { href: "/leads", label: "Leads", icon: SearchIcon },
  { href: "/profile", label: "Master profile", icon: UserRoundIcon },
  { href: "/cv", label: "CV versions", icon: FileTextIcon },
  { href: "/dashboard", label: "Stats", icon: BarChart3Icon },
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

/** The nav links; `pathname` marks the current one, and null marks none. */
function NavLinks({ pathname, onNavigate }: { pathname: string | null; onNavigate?: () => void }) {
  return (
    <ul className="grid gap-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-2.5 rounded-[10px] px-2.5 text-sm transition-colors lg:h-8",
                active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ActiveNavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return <NavLinks pathname={usePathname()} onNavigate={onNavigate} />;
}

/**
 * The nav with the current page marked. Reading the URL suspends while prerendering a route whose params are only known
 * at request time (/applications/[id]), so only this part waits; meanwhile the same links show with none marked.
 */
function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Suspense fallback={<NavLinks pathname={null} onNavigate={onNavigate} />}>
      <ActiveNavLinks onNavigate={onNavigate} />
    </Suspense>
  );
}

/** The current screen's name for screen readers in the phone's top bar. */
function CurrentScreenName() {
  const pathname = usePathname();
  return <span className="sr-only">{NAV.find(({ href }) => isActive(pathname, href))?.label}</span>;
}

const subscribeNothing = () => () => {};

/** Light, dark or follow the system, as a three-way switch that shows the current choice. */
function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known in the browser; render no selection on the server.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const options = [
    { value: "light", label: "Light", icon: SunIcon },
    { value: "dark", label: "Dark", icon: MoonIcon },
    { value: "system", label: "System", icon: MonitorIcon },
  ] as const;
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-0.5 rounded-full bg-muted p-0.5">
      {options.map(({ value, label, icon: Icon }) => {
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
              "flex h-9 items-center justify-center gap-1 rounded-full text-xs transition-colors lg:h-7",
              checked ? "bg-raised text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 rounded-md px-2.5">
      <Mark />
      <span className="text-[15px] font-semibold tracking-tight">Job Hunt</span>
    </Link>
  );
}

/**
 * The app's frame. Desktop: a labelled sidebar on the page ground with the mark, the nav and the theme switch, and the
 * canvas beside it. Below 768px the sidebar folds into a 48px top bar whose menu opens the nav as a full-screen sheet.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <a href="#main" className="sr-only z-50 rounded-full bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-6 border-r border-border bg-sidebar px-2.5 py-6 lg:flex">
        <Brand />
        <nav aria-label="Main">
          <NavList />
        </nav>
        <div className="mt-auto grid gap-2 px-1">
          <ThemeSwitch />
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-border bg-background px-2 lg:hidden">
        <Brand />
        <Suspense fallback={null}>
          <CurrentScreenName />
        </Suspense>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-muted"
        >
          <MenuIcon className="size-5" strokeWidth={1.6} aria-hidden="true" />
          <span className="sr-only">Open menu</span>
        </button>
      </header>

      {menuOpen && (
        <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-40 flex flex-col gap-6 bg-background px-4 py-2 lg:hidden">
          <div className="flex h-12 items-center justify-between">
            <Brand />
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="flex size-11 items-center justify-center rounded-full hover:bg-muted"
              autoFocus
            >
              <XIcon className="size-5" strokeWidth={1.6} aria-hidden="true" />
              <span className="sr-only">Close menu</span>
            </button>
          </div>
          <nav aria-label="Main">
            <NavList onNavigate={() => setMenuOpen(false)} />
          </nav>
          <div className="mt-auto pb-4">
            <ThemeSwitch />
          </div>
        </div>
      )}

      <div id="main" className="min-w-0 flex-1 px-5 pt-6 pb-12 md:px-8 md:pt-9 lg:px-10">
        <div className="mx-auto w-full max-w-[1200px]">{children}</div>
      </div>
    </div>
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
