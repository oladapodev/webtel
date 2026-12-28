import { Menu, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cx } from '../lib/format.ts';
import { ThemeToggleButton } from '../theme.tsx';
import { DocMarkdown } from './Markdown.tsx';
import { Playground } from './Playground.tsx';
import { extractToc, filterToc, type TocItem } from './toc.ts';
import { readSiteId, splitIntro } from './utils.ts';

function TocContents({
  items,
  activeId,
  filter,
  onFilterChange,
  onNavigate,
  filterId,
}: {
  items: TocItem[];
  activeId: string | null;
  filter: string;
  onFilterChange: (value: string) => void;
  onNavigate?: () => void;
  filterId: string;
}) {
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={filterId}
          type="search"
          value={filter}
          onChange={(event) => onFilterChange(event.target.value)}
          placeholder="Filter sections"
          aria-label="Filter sections"
          className="h-8 pl-8 text-sm"
        />
      </div>
      {items.length === 0 ? (
        <p className="px-2 text-sm text-muted-foreground">No sections match.</p>
      ) : (
        <nav aria-label="Documentation contents">
          <ul className="space-y-0.5">
            {items.map((item) => {
              const active = item.id === activeId;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={onNavigate}
                    aria-current={active ? 'location' : undefined}
                    className={cx(
                      'focus-ring block rounded-md px-2 py-1.5 text-sm transition-colors',
                      item.level === 3 && 'pl-5 text-[13px]',
                      active
                        ? 'bg-primary/10 font-medium text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {item.text}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}

export function DocsPage({ markdown }: { markdown: string }) {
  const origin = window.location.origin;
  const siteId = useMemo(() => readSiteId(window.location.search), []);
  const toc = useMemo(() => extractToc(markdown), [markdown]);
  const { intro, body } = useMemo(() => splitIntro(markdown), [markdown]);
  const [filter, setFilter] = useState('');
  const [tocOpen, setTocOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const filteredToc = useMemo(() => filterToc(toc, filter), [toc, filter]);

  useEffect(() => {
    if (!tocOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTocOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tocOpen]);

  useEffect(() => {
    let cancelled = false;
    const scrollToHash = () => {
      const raw = window.location.hash.slice(1);
      if (!raw) return;
      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch {}
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ block: 'start' });
    };
    scrollToHash();
    window.addEventListener('hashchange', scrollToHash);
    window.addEventListener('load', scrollToHash);
    if (document.fonts) {
      void document.fonts.ready.then(() => {
        if (!cancelled) scrollToHash();
      });
    }
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', scrollToHash);
      window.removeEventListener('load', scrollToHash);
    };
  }, []);

  useEffect(() => {
    const headings = toc
      .map((item) => document.getElementById(item.id))
      .filter((element): element is HTMLElement => element !== null);
    if (!headings.length) return;
    const update = () => {
      let current: string | null = null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= 100) current = heading.id;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = headings[headings.length - 1]?.id ?? current;
      }
      setActiveId(current);
    };
    const onScroll = () => update();
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [toc]);

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#docs-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <a
          href="/"
          aria-label="Webtel inbox"
          className="focus-ring flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground"
        >
          W
        </a>
        <span className="min-w-0 truncate text-sm font-semibold tracking-tight">
          Widget documentation
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={tocOpen ? 'Close contents' : 'Open contents'}
            aria-expanded={tocOpen}
            aria-controls="docs-contents-mobile"
            onClick={() => setTocOpen((open) => !open)}
          >
            {tocOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </Button>
          <ThemeToggleButton />
          <Button asChild variant="outline" size="sm">
            <a href="/" aria-label="Open inbox">
              <span className="sm:hidden">Inbox</span>
              <span className="hidden sm:inline">Open inbox</span>
            </a>
          </Button>
        </div>
      </header>

      {tocOpen ? (
        <div className="fixed inset-x-0 top-14 bottom-0 z-30 md:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close contents"
            onClick={() => setTocOpen(false)}
            className="absolute inset-0 bg-background/70"
          />
          <div
            id="docs-contents-mobile"
            className="relative z-10 max-h-full overflow-y-auto border-b border-border bg-background px-4 py-4 shadow-lg"
          >
            <TocContents
              items={filteredToc}
              activeId={activeId}
              filter={filter}
              onFilterChange={setFilter}
              onNavigate={() => setTocOpen(false)}
              filterId="docs-filter-mobile"
            />
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex w-full max-w-6xl flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar md:block">
          <div className="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto px-4 py-5">
            <p className="mb-2 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Contents
            </p>
            <TocContents
              items={filteredToc}
              activeId={activeId}
              filter={filter}
              onFilterChange={setFilter}
              filterId="docs-filter-desktop"
            />
          </div>
        </aside>

        <main id="docs-content" className="min-w-0 flex-1 scroll-mt-16 px-4 py-8 md:px-10">
          <div className="mx-auto w-full max-w-[72ch]">
            <DocMarkdown content={intro} origin={origin} siteId={siteId} />
            <Playground origin={origin} siteId={siteId} />
            <DocMarkdown content={body} origin={origin} siteId={siteId} />
          </div>
        </main>
      </div>
    </div>
  );
}
