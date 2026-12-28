import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Globe, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchSites, queryKeys } from '../cache.ts';
import { ColorSwatch } from '../components/ColorSwatch.tsx';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import { errorMessage } from '../lib/format.ts';
import { Link } from '../router.tsx';

export function WebsitesScreen() {
  const query = useQuery({ queryKey: queryKeys.sites, queryFn: fetchSites });
  const sites = query.data;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Websites</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose where Webtel appears and how the widget looks.
          </p>
        </div>
        <Button asChild>
          <Link to="/sites/new">
            <Plus aria-hidden="true" />
            Add website
          </Link>
        </Button>
      </div>

      <div className="mt-6">
        {query.isPending && (
          <div role="status" className="space-y-2">
            <span className="sr-only">Loading websites</span>
            {['one', 'two', 'three'].map((key) => (
              <Skeleton key={key} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        )}

        {query.isError && (
          <ErrorAlert message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        )}

        {sites && sites.length === 0 && (
          <Empty className="border border-dashed border-border bg-card py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Globe aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No websites yet</EmptyTitle>
              <EmptyDescription className="text-xs">
                Add a website, then install the widget on it to start receiving conversations.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild size="sm">
                <Link to="/sites/new">
                  <Plus aria-hidden="true" />
                  Add website
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {sites && sites.length > 0 && (
          <Card className="py-0">
            <ul className="divide-y divide-border">
              {sites.map((site) => (
                <li key={site.id}>
                  <Link
                    to={`/sites/${site.id}`}
                    className="focus-ring flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                      <ColorSwatch color={site.widget.accent} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {site.name}
                        </span>
                        <Badge
                          variant="outline"
                          className={
                            site.enabled
                              ? 'h-4 border-success/30 bg-success/10 px-1.5 text-[10px] text-success'
                              : 'h-4 border-border bg-muted px-1.5 text-[10px] text-muted-foreground'
                          }
                        >
                          {site.enabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {site.origins.join(', ')}
                      </span>
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
