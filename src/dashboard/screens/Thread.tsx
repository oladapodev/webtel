import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Mail, User } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Message, SessionStatus, SessionSummary, Site } from '../../shared/contract.ts';
import { ApiError, api } from '../api.ts';
import { fetchThread, queryKeys, type ThreadData } from '../cache.ts';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import {
  cx,
  errorMessage,
  formatClock,
  formatDay,
  formatFullTime,
  initials,
  isSafeHttpUrl,
} from '../lib/format.ts';
import { Link } from '../router.tsx';
import { AttachmentView } from './AttachmentView.tsx';
import { Composer } from './Composer.tsx';

interface TimelineDay {
  kind: 'day';
  key: string;
  label: string;
}

interface TimelineGroup {
  kind: 'group';
  key: string;
  role: 'visitor' | 'agent';
  messages: Message[];
}

type TimelineItem = TimelineDay | TimelineGroup;

function buildTimeline(messages: readonly Message[], now: number): TimelineItem[] {
  const items: TimelineItem[] = [];
  let currentDayKey = '';
  let group: { role: 'visitor' | 'agent'; messages: Message[]; lastAt: number } | null = null;

  const flushGroup = () => {
    if (!group) return;
    const first = group.messages[0];
    items.push({
      kind: 'group',
      key: `group-${first ? first.id : items.length}`,
      role: group.role,
      messages: group.messages,
    });
    group = null;
  };

  for (const message of messages) {
    const date = new Date(message.created_at);
    const dayKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    if (dayKey !== currentDayKey) {
      flushGroup();
      items.push({
        kind: 'day',
        key: `day-${dayKey}`,
        label: formatDay(message.created_at, now),
      });
      currentDayKey = dayKey;
    }
    if (!group || group.role !== message.role || message.created_at - group.lastAt > 5 * 60_000) {
      flushGroup();
      group = { role: message.role, messages: [message], lastAt: message.created_at };
    } else {
      group.messages.push(message);
      group.lastAt = message.created_at;
    }
  }
  flushGroup();
  return items;
}

function StatusSelect({
  value,
  onChange,
  disabled,
}: {
  value: SessionStatus;
  onChange: (value: SessionStatus) => void;
  disabled: boolean;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next === 'open' || next === 'pending' || next === 'resolved') onChange(next);
      }}
    >
      <SelectTrigger
        id="conversation-status"
        size="sm"
        aria-label="Conversation status"
        className="min-w-[104px] text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="open">Open</SelectItem>
        <SelectItem value="pending">Pending</SelectItem>
        <SelectItem value="resolved">Resolved</SelectItem>
      </SelectContent>
    </Select>
  );
}

function BackButton({ className = '' }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant="ghost"
          size="icon-sm"
          aria-label="Back to conversations"
          className={className}
        >
          <Link to="/">
            <ArrowLeft aria-hidden="true" />
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Back to conversations</TooltipContent>
    </Tooltip>
  );
}

export function Thread({
  sessionId,
  fallbackSession,
  sites,
}: {
  sessionId: string;
  fallbackSession?: SessionSummary;
  sites?: Site[];
}) {
  const queryClient = useQueryClient();
  const [statusError, setStatusError] = useState<string | null>(null);
  const threadQuery = useQuery({
    queryKey: queryKeys.thread(sessionId),
    queryFn: () => fetchThread(queryClient, sessionId),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const statusMutation = useMutation({
    mutationFn: (status: SessionStatus) =>
      api<{ ok: true }>(`sessions/${encodeURIComponent(sessionId)}`, {
        method: 'PATCH',
        json: { status },
      }),
    onSuccess: (_data, status) => {
      setStatusError(null);
      queryClient.setQueryData<ThreadData>(queryKeys.thread(sessionId), (old) =>
        old ? { ...old, session: { ...old.session, status } } : old,
      );
      queryClient.setQueryData<SessionSummary[]>(queryKeys.sessions, (old) =>
        old ? old.map((item) => (item.id === sessionId ? { ...item, status } : item)) : old,
      );
    },
    onError: (error) => setStatusError(errorMessage(error)),
  });

  const messages = threadQuery.data?.messages ?? [];
  const session = threadQuery.data?.session ?? fallbackSession;
  const site = sites?.find((item) => item.id === session?.site_id);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const lastTopRef = useRef(0);
  const lastCountRef = useRef(0);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const changed = messages.length !== lastCountRef.current;
    lastCountRef.current = messages.length;
    if (!element || !changed) return;
    if (stickRef.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  // Images and players change height after they load, so keep the newest message in view.
  const contentRef = useCallback((content: HTMLDivElement | null) => {
    if (!content) return;
    const observer = new ResizeObserver(() => {
      const element = scrollRef.current;
      if (element && stickRef.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    // Content that grows also leaves us far from the bottom; only scrolling up means the reader left.
    if (nearBottom) stickRef.current = true;
    else if (element.scrollTop < lastTopRef.current) stickRef.current = false;
    lastTopRef.current = element.scrollTop;
  };

  const notFound = threadQuery.error instanceof ApiError && threadQuery.error.status === 404;
  // Keep showing a loaded conversation when only a background refresh failed.
  if (threadQuery.isError && (notFound || !threadQuery.data)) {
    return (
      <section className="fixed inset-0 z-30 flex h-dvh min-h-0 min-w-0 flex-1 flex-col bg-background md:static md:z-auto md:h-full">
        <div className="flex items-center gap-2 border-b border-border bg-card p-3 md:hidden">
          <BackButton />
        </div>
        <div className="flex flex-1 items-center justify-center p-6">
          <Empty className="w-full max-w-sm">
            <EmptyHeader>
              <EmptyTitle>
                {notFound ? 'Conversation not found' : 'Could not load conversation'}
              </EmptyTitle>
              <EmptyDescription>
                {notFound
                  ? 'This conversation may have been deleted.'
                  : errorMessage(threadQuery.error)}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex justify-center gap-2">
                {!notFound && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void threadQuery.refetch()}
                  >
                    Retry
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link to="/">Back to inbox</Link>
                </Button>
              </div>
            </EmptyContent>
          </Empty>
        </div>
      </section>
    );
  }

  const timeline = buildTimeline(messages, Date.now());
  const pageUrl = session?.page_url ?? '';
  const name = session?.name || 'Visitor';
  const siteLabel = site?.name || session?.site_id || 'Website';

  return (
    <section className="fixed inset-0 z-30 flex h-dvh min-h-0 min-w-0 flex-1 flex-col bg-background md:static md:z-auto md:h-full">
      <header className="shrink-0 border-b border-border bg-card px-3 py-2.5 md:px-4 md:py-3">
        <div className="flex items-center gap-2.5">
          <BackButton className="md:hidden" />
          <Avatar className="hidden sm:flex">
            <AvatarFallback className="text-xs font-semibold">{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <h1 className="min-w-0 truncate text-sm font-semibold text-foreground md:text-base">
                {name}
              </h1>
              <span aria-hidden="true" className="shrink-0 text-muted-foreground/60">
                ·
              </span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{siteLabel}</span>
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-x-3 text-xs text-muted-foreground">
              {session?.email && (
                <a
                  href={`mailto:${session.email}`}
                  className="focus-ring inline-flex min-w-0 items-center gap-1 rounded hover:text-foreground"
                >
                  <Mail className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{session.email}</span>
                </a>
              )}
              {pageUrl && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  {isSafeHttpUrl(pageUrl) ? (
                    <a
                      href={pageUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      title={pageUrl}
                      className="focus-ring inline-flex min-w-0 items-center gap-1 rounded hover:text-foreground"
                    >
                      <span className="max-w-[320px] truncate">{pageUrl}</span>
                      <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="max-w-[320px] truncate">{pageUrl}</span>
                  )}
                </span>
              )}
              {!session?.email && !pageUrl && (
                <span className="inline-flex items-center gap-1">
                  <User className="size-3" aria-hidden="true" />
                  Visitor
                </span>
              )}
            </div>
          </div>
          {session && (
            <div className="flex shrink-0 items-center gap-1.5">
              {statusMutation.isPending && (
                <Spinner aria-hidden="true" className="size-3.5 text-muted-foreground" />
              )}
              <StatusSelect
                value={session.status}
                disabled={statusMutation.isPending}
                onChange={(status) => statusMutation.mutate(status)}
              />
            </div>
          )}
        </div>
        {statusError && <ErrorAlert message={statusError} className="mt-2" />}
      </header>

      {threadQuery.isPending ? (
        <div
          role="status"
          className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Spinner aria-hidden="true" />
          Loading conversation…
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onScroll={onScroll}
            role="log"
            aria-label="Conversation messages"
            aria-live="polite"
            className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-5"
          >
            {timeline.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 text-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No messages yet</EmptyTitle>
                    <EmptyDescription className="text-xs">
                      Send the first reply below.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            ) : (
              <div ref={contentRef} className="flex flex-col gap-4">
                {timeline.map((item) => {
                  if (item.kind === 'day') {
                    return (
                      <div key={item.key} className="flex items-center gap-3 py-1">
                        <Separator className="flex-1" />
                        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                          {item.label}
                        </span>
                        <Separator className="flex-1" />
                      </div>
                    );
                  }
                  const lastMessage = item.messages[item.messages.length - 1];
                  const isAgent = item.role === 'agent';
                  return (
                    <div
                      key={item.key}
                      className={cx(
                        'flex max-w-[88%] flex-col gap-1 md:max-w-[78%]',
                        isAgent ? 'ml-auto items-end' : 'items-start',
                      )}
                    >
                      {item.messages.map((message) => (
                        <div
                          key={message.id}
                          className={cx(
                            'flex max-w-full flex-col gap-1',
                            isAgent ? 'items-end' : 'items-start',
                          )}
                        >
                          {message.body && (
                            <div
                              className={cx(
                                'w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-relaxed',
                                isAgent
                                  ? 'bg-primary text-primary-foreground'
                                  : 'border border-border bg-card text-card-foreground',
                              )}
                            >
                              {message.body}
                            </div>
                          )}
                          {message.attachment && (
                            <AttachmentView
                              attachment={message.attachment}
                              messageId={message.id}
                              sessionId={sessionId}
                            />
                          )}
                        </div>
                      ))}
                      {lastMessage && (
                        <div className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
                          <span>{isAgent ? 'You' : 'Visitor'}</span>
                          <span aria-hidden="true">·</span>
                          <time
                            dateTime={new Date(lastMessage.created_at).toISOString()}
                            title={formatFullTime(lastMessage.created_at)}
                          >
                            {formatClock(lastMessage.created_at)}
                          </time>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <Composer conversationId={sessionId} />
        </>
      )}
    </section>
  );
}
