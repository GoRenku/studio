import type { ComponentProps } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';

/**
 * A dashed card at the end of a media card grid that starts a new item; sized like a 16:9 card.
 * Takes button props so it can be a dialog or menu trigger.
 */
export function MediaCardCreateTile({
  label,
  className,
  ...buttonProps
}: Omit<ComponentProps<typeof Button>, 'children'> & { label: string }) {
  return (
    <Button
      type='button'
      variant='ghost'
      className={cn(
        'group aspect-video h-auto w-full flex-col gap-2 rounded-md border border-dashed border-border text-muted-foreground hover:border-primary hover:bg-transparent hover:text-foreground',
        className
      )}
      {...buttonProps}
    >
      <span className='flex h-8 w-8 items-center justify-center rounded-full border border-border group-hover:border-primary'>
        <Plus aria-hidden='true' className='h-4 w-4' />
      </span>
      <span className='text-[13px] font-semibold'>{label}</span>
    </Button>
  );
}
