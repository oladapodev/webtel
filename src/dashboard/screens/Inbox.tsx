import { useQuery } from '@tanstack/react-query';
import { MessageSquarePlus, Search, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { SessionStatus, SessionSummary, Site } from '../../shared/contract.ts';
import { fetchSessions, fetchSites, queryKeys } from '../cache.ts';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import { useSendFailed } from '../composer.tsx';
import { cx, errorMessage, formatFullTime, formatRelativeTime } from '../lib/format.ts';
import { useRealtime } from '../realtime.tsx';
import { Link, navigate } from '../router.tsx';
import { Thread } from './Thread.tsx';

type StatusFilter = 'all' | SessionStatus;

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
];

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function statusBadgeClass(status: SessionStatus): string {
  if (status === 'open') return 'border-primary/20 bg-primary/10 text-primary';
  if (status === 'pending') return 'border-warning/30 bg-warning/10 text-warning';
  return 'border-border bg-muted text-muted-foreground';
}

function LastMessage({ session }: { session: SessionSummary }) {
  const failed = useSendFailed(session.id);
  return (
    <p
      className={cx(
        'min-w-0 flex-1 truncate text-xs',
        failed ? 'text-destructive' : 'text-muted-foreground',
      )}
    >
      {failed ? 'Reply not sent' : session.last_message || 'No messages yet'}
    </p>
  );
}

export function ConversationList({
  sessions,
  sites,
  selectedId,
  loading,
  error,
  onRetry,
}: {
  sessions: SessionSummary[];
  sites?: Site[];
  selectedId: string | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [siteFilter, setSiteFilter] = useState('all');
  const { unread, connected, replaced, markRead } = useRealtime();
  const now = useNow();

  const counts = useMemo(() => {
    const result = { all: sessions.length, open: 0, pending: 0, resolved: 0 };
    for (const session of sessions) result[session.status] += 1;
    return result;
  }, [sessions]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sessions.filter((session) => {
      if (statusFilter !== 'all' && session.status !== statusFilter) return false;
      if (siteFilter !== 'all' && session.site_id !== siteFilter) return false;
      if (!query) return true;
      return [session.name, session.email, session.last_message]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [sessions, search, statusFilter, siteFilter]);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setSiteFilter('all');
  };

  const selectSession = (id: string) => {
    markRead(id);
    navigate(`/chat/${id}`);
  };

  return (
    <aside
      className={cx(
        'min-h-0 w-full shrink-0 flex-col border-border md:flex md:w-80 md:border-r lg:w-96',
        selectedId ? 'hidden md:flex' : 'flex',
      )}
    >
      <div className="shrink-0 border-b border-border bg-card px-3 pb-2.5 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold tracking-tight text-foreground">Inbox</h1>
          {sites && sites.length > 0 && (
            <Select value={siteFilter} onValueChange={setSiteFilter}>
              <SelectTrigger
                size="sm"
                aria-label="Filter by website"
                className="max-w-[150px] text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All websites</SelectItem>
                {sites.map((site) => (
                  <SelectItem key={site.id} value={site.id}>
                    {site.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="mt-2.5">
          <FieldLabel htmlFor="conversation-search" className="sr-only">
            Search conversations
          </FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              id="conversation-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email or message"
            />
          </InputGroup>
        </div>
        <Tabs
          value={statusFilter}
          onValueChange={(value) => setStatusFilter(value as StatusFilter)}
          className="mt-2.5 gap-0"
        >
          <TabsList className="grid w-full grid-cols-4">
            {STATUS_OPTIONS.map((option) => (
              <TabsTrigger key={option.value} value={option.value} className="text-xs">
                {option.label} {counts[option.value]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {!connected && (
        <Alert
          role="status"
          className="shrink-0 rounded-none border-x-0 border-t-0 border-warning/30 bg-warning/10 px-3 py-2 text-[11px] text-warning"
        >
          <WifiOff aria-hidden="true" />
          <AlertDescription className="text-[11px] text-warning">
            {replaced ? 'Inbox is open in another tab.' : 'Connection interrupted. Reconnecting…'}
          </AlertDescription>
        </Alert>
      )}

      <section aria-label="Conversations" className="min-h-0 flex-1 overflow-y-auto">
        {loading && sessions.length === 0 && (
          <div role="status" className="space-y-3 p-3">
            <span className="sr-only">Loading conversations</span>
            {['one', 'two', 'three', 'four', 'five', 'six'].map((key) => (
              <div key={key} className="space-y-2 px-1 py-2">
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-5/6" />
              </div>
            ))}
          </div>
        )}

        {error != null && sessions.length === 0 && !loading && (
          <div className="p-3">
            <ErrorAlert message={errorMessage(error)} onRetry={onRetry} />
          </div>
        )}

        {!loading && error == null && sessions.length === 0 && (
          <Empty className="px-6 py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquarePlus aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No conversations yet</EmptyTitle>
              <EmptyDescription className="text-xs">
                Add a website and install the widget to start receiving messages.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild size="sm">
                <Link to="/sites/new">Add website</Link>
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {sessions.length > 0 && filtered.length === 0 && (
          <Empty className="px-6 py-12">
            <EmptyHeader>
              <EmptyTitle>No conversations match</EmptyTitle>
              <EmptyDescription className="text-xs">
                Try another search or status filter.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {filtered.length > 0 && (
          <ul className="divide-y divide-border">
            {filtered.map((session) => {
              const selected = selectedId === session.id;
              const isUnread = unread.has(session.id);
              return (
                <li key={session.id}>
                  <button
                    type="button"
                    onClick={() => selectSession(session.id)}
                    aria-pressed={selected}
                    className={cx(
                      'focus-ring block w-full px-3 py-2.5 text-left transition-colors',
                      selected ? 'bg-accent' : 'hover:bg-muted/60',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={cx(
                          'size-2 shrink-0 rounded-full',
                          isUnread ? 'bg-primary' : 'bg-transparent',
                        )}
                      />
                      {isUnread && <span className="sr-only">Unread</span>}
                      <span
                        className={cx(
                          'min-w-0 flex-1 truncate text-sm text-foreground',
                          isUnread ? 'font-semibold' : 'font-medium',
                        )}
                      >
                        {session.name || 'Visitor'}
                      </span>
                      <time
                        dateTime={new Date(session.updated_at).toISOString()}
                        title={formatFullTime(session.updated_at)}
                        className="shrink-0 text-[11px] text-muted-foreground"
                      >
                        {formatRelativeTime(session.updated_at, now)}
                      </time>
                    </div>
                    <div className="mt-1 flex items-center gap-2 pl-4">
                      <LastMessage session={session} />
                      <Badge
                        variant="outline"
                        className={cx('h-4 px-1.5 text-[10px]', statusBadgeClass(session.status))}
                      >
                        {session.status === 'open'
                          ? 'Open'
                          : session.status === 'pending'
                            ? 'Pending'
                            : 'Resolved'}
                      </Badge>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}

export function Inbox({ chatId }: { chatId: string | null }) {
  const sessionsQuery = useQuery({ queryKey: queryKeys.sessions, queryFn: fetchSessions });
  const sitesQuery = useQuery({ queryKey: queryKeys.sites, queryFn: fetchSites });
  const sessions = sessionsQuery.data ?? [];
  const fallbackSession = chatId ? sessions.find((item) => item.id === chatId) : undefined;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <ConversationList
        sessions={sessions}
        sites={sitesQuery.data}
        selectedId={chatId}
        loading={sessionsQuery.isPending}
        error={sessionsQuery.error}
        onRetry={() => void sessionsQuery.refetch()}
      />
      {chatId ? (
        <Thread
          key={chatId}
          sessionId={chatId}
          fallbackSession={fallbackSession}
          sites={sitesQuery.data}
        />
      ) : (
        <section className="hidden min-h-0 min-w-0 flex-1 flex-col items-center justify-center bg-background p-6 text-center md:flex">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquarePlus aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>Select a conversation</EmptyTitle>
              <EmptyDescription className="text-xs">
                Choose a conversation from the list to read and reply.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </section>
      )}
    </div>
  );
}
