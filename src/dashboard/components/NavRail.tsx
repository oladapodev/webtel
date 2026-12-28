import { BookOpen, Globe, MessageSquare, Settings, Wifi, WifiOff } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cx } from '../lib/format.ts';
import { useRealtime } from '../realtime.tsx';
import type { Route } from '../router.tsx';
import { Link, useRoute } from '../router.tsx';
import { ThemeToggleButton } from '../theme.tsx';

interface NavItem {
  to: string;
  label: string;
  icon: typeof MessageSquare;
  active: (route: Route) => boolean;
}

const items: NavItem[] = [
  {
    to: '/',
    label: 'Inbox',
    icon: MessageSquare,
    active: (route) => route.name === 'inbox' || route.name === 'chat',
  },
  {
    to: '/sites',
    label: 'Websites',
    icon: Globe,
    active: (route) => route.name === 'sites' || route.name === 'site' || route.name === 'site-new',
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: Settings,
    active: (route) => route.name === 'settings',
  },
];

function ConnectionIndicator() {
  const { connected, replaced } = useRealtime();
  const label = connected
    ? 'Live updates connected'
    : replaced
      ? 'Inbox open in another tab'
      : 'Connection interrupted. Reconnecting.';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="status"
          aria-label={label}
          className="flex size-8 items-center justify-center rounded-lg"
        >
          {connected ? (
            <Wifi className="size-4 text-success" aria-hidden="true" />
          ) : (
            <WifiOff className="size-4 text-warning" aria-hidden="true" />
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function NavRail() {
  const route = useRoute();
  return (
    <>
      <aside className="hidden w-[68px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar py-3 md:flex">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to="/"
              aria-label="Webtel inbox"
              className="focus-ring flex size-9 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground"
            >
              W
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">Webtel inbox</TooltipContent>
        </Tooltip>
        <nav aria-label="Main" className="mt-4 flex flex-col items-center gap-1">
          {items.map((item) => {
            const active = item.active(route);
            const Icon = item.icon;
            return (
              <Tooltip key={item.to}>
                <TooltipTrigger asChild>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'focus-ring flex h-14 w-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors',
                      active
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href="/docs"
                target="_blank"
                rel="noopener"
                aria-label="Widget documentation"
                className="focus-ring flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <BookOpen className="size-4" aria-hidden="true" />
              </a>
            </TooltipTrigger>
            <TooltipContent side="right">Widget documentation</TooltipContent>
          </Tooltip>
          <ConnectionIndicator />
          <ThemeToggleButton />
        </div>
      </aside>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 flex min-h-14 items-center justify-around border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {items.map((item) => {
          const active = item.active(route);
          const Icon = item.icon;
          return (
            <Tooltip key={item.to}>
              <TooltipTrigger asChild>
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'focus-ring flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition-colors',
                    active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top">{item.label}</TooltipContent>
            </Tooltip>
          );
        })}
        <Tooltip>
          <TooltipTrigger asChild>
            <a
              href="/docs"
              target="_blank"
              rel="noopener"
              aria-label="Widget docs"
              className="focus-ring flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <BookOpen className="size-5" aria-hidden="true" />
              <span>Docs</span>
            </a>
          </TooltipTrigger>
          <TooltipContent side="top">Widget documentation</TooltipContent>
        </Tooltip>
      </nav>
    </>
  );
}
