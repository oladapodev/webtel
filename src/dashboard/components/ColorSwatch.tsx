import { cn } from '@/lib/utils';

export function ColorSwatch({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: color }}
      className={cn('inline-block size-3 rounded-full border border-border', className)}
    />
  );
}
