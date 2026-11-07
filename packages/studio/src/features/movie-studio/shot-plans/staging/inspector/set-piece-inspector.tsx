import { Lock, LockOpen } from 'lucide-react';
import { Button } from '@/ui/button';
import { InspectorHeader, type InspectorContext } from './inspector-parts';

/** A part of the shared Location set. Moving it changes every scene at the Location. */
export function SetPieceInspector({ context, pieceKey, setLocked, onToggleSetLock }: {
  context: InspectorContext;
  pieceKey: string;
  setLocked: boolean;
  onToggleSetLock(): void;
}) {
  const location = context.live.location;
  const piece = location?.layout.objects.find((object) => object.key === pieceKey);
  if (!location || !piece) return null;
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={piece.label} note={`${location.name} set · ${piece.blocks.length} ${piece.blocks.length === 1 ? 'block' : 'blocks'}`} />
      <p className='rounded-md bg-muted/60 px-2 py-1.5 text-xs text-muted-foreground'>
        The set is shared by every scene at {location.name}. Moving a piece changes all of them.
      </p>
      <Button variant='outline' size='sm' className='gap-1.5 self-start' onClick={onToggleSetLock}>
        {setLocked ? <LockOpen className='size-3.5' /> : <Lock className='size-3.5' />}
        {setLocked ? 'Unlock the set' : 'Lock the set'}
      </Button>
      {setLocked ? null : <p className='text-[11px] text-muted-foreground'>Drag this piece in the set view to move it.</p>}
    </div>
  );
}
