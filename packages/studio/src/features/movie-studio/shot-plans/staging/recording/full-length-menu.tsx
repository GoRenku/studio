import { ChevronDownIcon, PlusIcon } from 'lucide-react';
import { stagingCameraOnAirThroughout, type ShotPlanStaging } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import type { StagingStills } from './staging-stills';
import { StillPicture } from './still-picture';

/**
 * Lists every camera to turn its full-length video on or off. A camera the
 * cuts keep on air throughout is already the Edit, so it cannot be turned on.
 */
export function FullLengthMenu(props: {
  staging: ShotPlanStaging;
  stills: StagingStills | null;
  disabled: boolean;
  onToggle(cameraKey: string, on: boolean): void;
}) {
  const { staging } = props;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant='outline' size='sm' className='gap-2 self-start' disabled={props.disabled}>
          <PlusIcon className='size-3.5' />
          Full-length video
          <ChevronDownIcon className='size-3.5 text-muted-foreground' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' side='top' className='w-96'>
        {staging.cameras.map((camera) => {
          const on = camera.fullLength === true;
          const wholeEdit = stagingCameraOnAirThroughout(staging, camera.key);
          return (
            <DropdownMenuCheckboxItem key={camera.key} checked={on} disabled={wholeEdit && !on}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) => props.onToggle(camera.key, checked === true)}>
              <StillPicture url={props.stills?.cameras.get(camera.key)} className='h-[22px] w-10' />
              <span className='min-w-0 flex-1 truncate'>{camera.label}</span>
              <span className='text-[11px] tabular-nums text-muted-foreground'>{wholeEdit ? 'Already the whole edit' : `${camera.lens} mm`}</span>
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
