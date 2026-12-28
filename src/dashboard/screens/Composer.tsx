import { AlertCircle, Paperclip, Send, X } from 'lucide-react';
import type { ClipboardEvent, DragEvent, FormEvent, KeyboardEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupTextarea } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MAX_MESSAGE } from '../../shared/contract.ts';
import { useComposerActions, useComposerState } from '../composer.tsx';
import { cx, formatBytes } from '../lib/format.ts';

export function Composer({ conversationId }: { conversationId: string }) {
  const state = useComposerState(conversationId);
  const actions = useComposerActions();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || textarea.value !== state.text) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [state.text]);

  const canSend = !state.sending && (state.text.trim().length > 0 || state.file !== null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend) return;
    actions.send(conversationId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) actions.send(conversationId);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (state.sending) return;
    const items = event.clipboardData.items;
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          actions.pickFile(conversationId, file);
          return;
        }
      }
    }
  };

  const hasFiles = (event: DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer.types).includes('Files');

  const onDragEnter = (event: DragEvent<HTMLFormElement>) => {
    if (state.sending || !hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const onDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (state.sending || !hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (state.sending) return;
    const file = event.dataTransfer.files[0];
    if (file) actions.pickFile(conversationId, file);
  };

  const hint = state.sending
    ? { text: 'Sending…', tone: 'muted' as const }
    : dragging
      ? { text: 'Drop file to attach.', tone: 'muted' as const }
      : state.hint;

  return (
    <form
      onSubmit={onSubmit}
      aria-busy={state.sending}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="shrink-0 border-t border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-4"
    >
      <InputGroup
        className={cx(
          // An empty reply disables Send, which would otherwise make the whole box look disabled.
          'bg-card! opacity-100!',
          'h-auto flex-col items-stretch rounded-xl border bg-card p-0',
          dragging ? 'border-primary ring-3 ring-primary/20' : 'border-border',
        )}
      >
        {state.failure && (
          <Alert variant="destructive" className="m-2 mb-0 px-3 py-2">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center gap-2 text-xs text-destructive">
              <p className="min-w-0 flex-1 break-words">{state.failure.message}</p>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => actions.retry(conversationId)}
                  disabled={state.sending}
                >
                  Retry
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Dismiss failed message"
                      disabled={state.sending}
                      onClick={() => actions.dismissFailure(conversationId)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Dismiss failed message</TooltipContent>
                </Tooltip>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {state.file && (
          <div className="mx-2 mt-2 flex items-center gap-2 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs text-foreground">
            <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate" title={state.file.name}>
              {state.file.name}
            </span>
            <span className="shrink-0 text-muted-foreground">{formatBytes(state.file.size)}</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => actions.removeFile(conversationId)}
                  aria-label="Remove attachment"
                  disabled={state.sending}
                >
                  <X aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Remove attachment</TooltipContent>
            </Tooltip>
          </div>
        )}

        <div className="px-2 pt-1">
          <FieldLabel htmlFor={`reply-${conversationId}`} className="sr-only">
            Message
          </FieldLabel>
          <InputGroupTextarea
            id={`reply-${conversationId}`}
            ref={textareaRef}
            value={state.text}
            onChange={(event) => actions.setText(conversationId, event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            maxLength={MAX_MESSAGE}
            rows={1}
            readOnly={state.sending}
            placeholder={state.file ? 'Add a caption (optional)…' : 'Write a reply…'}
            className="block max-h-40 min-h-10 resize-none overflow-y-auto px-1 py-1.5 text-base placeholder:text-muted-foreground md:text-sm"
          />
        </div>

        <div className="flex items-center gap-2 px-2 pb-2 pt-1">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) actions.pickFile(conversationId, file);
              event.target.value = '';
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label="Attach file"
            disabled={state.sending}
            onClick={() => fileInputRef.current?.click()}
            className="px-2"
          >
            <Paperclip aria-hidden="true" />
            <span>Attach</span>
          </Button>
          <span
            role={hint?.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'min-w-0 flex-1 truncate text-[11px]',
              hint?.tone === 'error'
                ? 'text-destructive'
                : hint?.tone === 'success'
                  ? 'text-success'
                  : 'text-muted-foreground',
            )}
          >
            {hint?.text ?? 'Replies are sent directly to the visitor.'}
          </span>
          {state.text.length >= 2500 && (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {state.text.length}/{MAX_MESSAGE}
            </span>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={!canSend}
            className="min-w-[76px]"
            aria-label="Send reply"
          >
            {state.sending ? (
              <Spinner className="size-3.5" aria-hidden="true" />
            ) : (
              <Send aria-hidden="true" />
            )}
            <span>Send</span>
          </Button>
        </div>
      </InputGroup>
    </form>
  );
}
