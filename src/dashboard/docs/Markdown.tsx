import type { ReactNode } from 'react';
import { Children, isValidElement, useMemo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cx } from '../lib/format.ts';
import { CodeBlock } from './CodeBlock.tsx';
import { fillPlaceholders } from './utils.ts';

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS = [rehypeSlug];

interface CodeElementProps {
  className?: string;
  children?: ReactNode;
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<CodeElementProps>(node)) return textOf(node.props.children);
  return '';
}

function extractCode(children: ReactNode): { text: string; language: string } {
  const first = Children.toArray(children)[0];
  if (isValidElement<CodeElementProps>(first)) {
    const className = typeof first.props.className === 'string' ? first.props.className : '';
    const match = /(?:^|\s)language-([^\s]+)/.exec(className);
    return { text: textOf(first.props.children), language: match?.[1] ?? 'text' };
  }
  return { text: textOf(children), language: 'text' };
}

function DocHeading({
  level,
  id,
  children,
}: {
  level: 1 | 2 | 3 | 4;
  id?: string;
  children?: ReactNode;
}) {
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4';
  const style = {
    1: 'text-3xl font-semibold tracking-tight',
    2: 'mt-10 border-b border-border pb-2 text-2xl font-semibold tracking-tight',
    3: 'mt-7 text-lg font-semibold',
    4: 'mt-5 text-base font-semibold',
  }[level];
  return (
    <Tag id={id} className={cx('scroll-mt-24', style)}>
      {children}
      {id ? (
        <a
          href={`#${id}`}
          aria-label="Link to this section"
          className="ml-2 align-middle text-sm font-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground"
        >
          #
        </a>
      ) : null}
    </Tag>
  );
}

export function DocMarkdown({
  content,
  origin,
  siteId,
}: {
  content: string;
  origin: string;
  siteId: string | null;
}) {
  const components = useMemo<Components>(
    () => ({
      h1: ({ id, children }) => (
        <DocHeading level={1} id={id}>
          {children}
        </DocHeading>
      ),
      h2: ({ id, children }) => (
        <DocHeading level={2} id={id}>
          {children}
        </DocHeading>
      ),
      h3: ({ id, children }) => (
        <DocHeading level={3} id={id}>
          {children}
        </DocHeading>
      ),
      h4: ({ id, children }) => (
        <DocHeading level={4} id={id}>
          {children}
        </DocHeading>
      ),
      p: ({ children }) => <p className="my-4 text-[15px] leading-7">{children}</p>,
      a: ({ href, children }) => (
        <a
          href={href}
          className="font-medium text-primary underline underline-offset-4 break-words hover:text-primary/80"
        >
          {children}
        </a>
      ),
      ul: ({ children }) => <ul className="my-4 list-disc space-y-1 pl-6">{children}</ul>,
      ol: ({ children }) => <ol className="my-4 list-decimal space-y-1 pl-6">{children}</ol>,
      li: ({ children }) => (
        <li className="text-[15px] leading-7 marker:text-muted-foreground">{children}</li>
      ),
      strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
      em: ({ children }) => <em>{children}</em>,
      del: ({ children }) => <del className="line-through">{children}</del>,
      blockquote: ({ children }) => (
        <Alert role="note" className="my-5">
          <AlertDescription className="text-foreground/90">{children}</AlertDescription>
        </Alert>
      ),
      hr: () => <Separator className="my-8" />,
      pre: ({ children }) => {
        const { text, language } = extractCode(children);
        return (
          <CodeBlock
            code={fillPlaceholders(text, origin, siteId).replace(/\n$/, '')}
            language={language}
          />
        );
      },
      code: ({ className, children }) => {
        if (typeof className === 'string' && className.includes('language-')) {
          return <code className={className}>{children}</code>;
        }
        return (
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            {typeof children === 'string' ? fillPlaceholders(children, origin, siteId) : children}
          </code>
        );
      },
      table: ({ children }) => (
        <div className="my-5 w-full overflow-x-auto rounded-lg border border-border">
          <Table className="[&_td]:align-top [&_td]:whitespace-normal [&_th]:whitespace-normal">
            {children}
          </Table>
        </div>
      ),
      thead: ({ children }) => <TableHeader>{children}</TableHeader>,
      tbody: ({ children }) => <TableBody>{children}</TableBody>,
      tr: ({ children }) => <TableRow>{children}</TableRow>,
      th: ({ children }) => <TableHead>{children}</TableHead>,
      td: ({ children }) => <TableCell>{children}</TableCell>,
    }),
    [origin, siteId],
  );

  return (
    <Markdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      components={components}
      skipHtml
    >
      {content}
    </Markdown>
  );
}
