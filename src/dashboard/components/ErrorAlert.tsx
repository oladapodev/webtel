import { AlertCircle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function ErrorAlert({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Alert variant="destructive" className={cn('px-3 py-2', className)}>
      <AlertCircle aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center gap-2 text-xs text-destructive">
        <span className="min-w-0 flex-1 break-words">{message}</span>
        {onRetry && (
          <Button type="button" size="xs" variant="outline" onClick={onRetry}>
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
