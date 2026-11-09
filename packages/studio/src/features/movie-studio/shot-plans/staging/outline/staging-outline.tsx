import type { ReactNode } from 'react';
import { Box, Camera, Image as ImageIcon, Lock, LockOpen, Package, Plus, User, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import type { StagePick } from '../scene/stage-world';
import type { StagingSelection } from '../staging-selection';
import type { StagingFrameState } from '../scene/staging-evaluation';

export interface StagingOutlineProps {
  live: StudioResolvedStaging;
  state: StagingFrameState;
  selection: StagingSelection | null;
  setLocked: boolean;
  onSelect(pick: StagePick): void;
  onToggleSetLock(): void;
  onNewCameraFromView(): void;
}

/** Everything in the staging, grouped the way the set view shows it. */
export function StagingOutline({ live, state, selection, setLocked, onSelect, onToggleSetLock, onNewCameraFromView }: StagingOutlineProps) {
  const { staging } = live;
  const isSelected = (pick: StagePick) => selection?.kind === pick.kind && selection.key === pick.key;
  const item = (pick: StagePick, icon: ReactNode, label: string, trailing?: ReactNode) => (
    <Button
      key={`${pick.kind}:${pick.key}`}
      variant='ghost'
      size='sm'
      onClick={() => onSelect(pick)}
      className={cn('h-7 w-full justify-start gap-2 px-2 font-normal', isSelected(pick) && 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/60')}
    >
      {icon}
      <span className='min-w-0 flex-1 truncate text-left'>{label}</span>
      {trailing}
    </Button>
  );
  const swatch = (color: string) => <span className='size-2.5 shrink-0 rounded-sm' style={{ backgroundColor: color }} />;
  const propNames = new Map(live.propStandIns.map((entry) => [entry.propId, entry.name]));
  return (
    <nav aria-label='Staging contents' className='flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-2 text-sm'>
      <OutlineSection title='Cameras'>
        {staging.cameras.map((camera) => item(
          { kind: 'camera', key: camera.key },
          <Camera className='size-3.5 shrink-0 text-muted-foreground' />,
          camera.label,
          <span className='flex items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground'>
            {Math.round(state.cameras.get(camera.key)?.lens ?? camera.lens)} mm
            {state.cutCamera === camera.key ? <span aria-label='On air' className='size-2 rounded-full bg-red-500' /> : null}
          </span>,
        ))}
        <Button variant='ghost' size='sm' className='h-7 w-full justify-start gap-2 px-2 font-normal text-muted-foreground' onClick={onNewCameraFromView}>
          <Plus className='size-3.5 shrink-0' />
          New camera from this view
        </Button>
      </OutlineSection>
      <OutlineSection title='Cast'>
        {live.castStandIns.map((entry) => item(
          { kind: 'figure', key: `cast:${entry.castMemberId}` },
          <User className='size-3.5 shrink-0 text-muted-foreground' />,
          entry.name,
          swatch(entry.standIn.color),
        ))}
      </OutlineSection>
      {staging.extras.length > 0 ? (
        <OutlineSection title='Extras · this plan'>
          {staging.extras.map((extra) => item(
            { kind: 'figure', key: `extra:${extra.key}` },
            <Users className='size-3.5 shrink-0 text-muted-foreground' />,
            extra.label,
            swatch(extra.standIn.color),
          ))}
        </OutlineSection>
      ) : null}
      {staging.props.length > 0 ? (
        <OutlineSection title='Props'>
          {staging.props.map((prop) => item(
            { kind: 'object', key: `prop:${prop.propId}` },
            <Package className='size-3.5 shrink-0 text-muted-foreground' />,
            propNames.get(prop.propId) ?? prop.propId,
          ))}
        </OutlineSection>
      ) : null}
      {staging.dressing.length > 0 ? (
        <OutlineSection title='Dressing · this plan'>
          {staging.dressing.map((dressing) => item(
            { kind: 'object', key: `dressing:${dressing.key}` },
            dressing.imageCard ? <ImageIcon className='size-3.5 shrink-0 text-muted-foreground' /> : <Box className='size-3.5 shrink-0 text-muted-foreground' />,
            dressing.label,
          ))}
        </OutlineSection>
      ) : null}
      {live.location ? (
        <OutlineSection
          title={`Set · ${live.location.name}`}
          action={
            <Button variant='ghost' size='sm' className='h-6 gap-1 px-1.5 text-[11px]' onClick={onToggleSetLock}>
              {setLocked ? <Lock className='size-3' /> : <LockOpen className='size-3' />}
              {setLocked ? 'Locked' : 'Unlocked'}
            </Button>
          }
        >
          {live.location.layout.objects.map((object) => item(
            { kind: 'setPiece', key: object.key },
            <Box className='size-3.5 shrink-0 text-muted-foreground' />,
            object.label,
          ))}
        </OutlineSection>
      ) : null}
    </nav>
  );
}

function OutlineSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className='flex flex-col gap-0.5'>
      <div className='flex h-6 items-center justify-between px-2'>
        <h3 className='truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
