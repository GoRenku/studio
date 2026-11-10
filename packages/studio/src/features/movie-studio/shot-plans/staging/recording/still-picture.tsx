import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/** A still of the staging, or a muted slot until it is ready. */
export function StillPicture({ url, className, style }: { url: string | undefined; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden='true' data-still={url ? 'ready' : 'pending'}
      className={cn('shrink-0 rounded-[3px] bg-muted bg-cover bg-center', className)}
      style={url ? { ...style, backgroundImage: `url(${url})` } : style} />
  );
}
