import { useState } from 'react';
import { AgentRequestChoices } from '@/ui/agent-request';
import { Button } from '@/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/ui/dialog';
import { MediaCardCreateTile } from '@/ui/media-card/media-card-create-tile';
import { useSceneHasBeats } from '../scenes/use-scene-has-beats';
import { shotPlanStartChoices } from './shot-plan-start-choices';

/** The grid's "New shot plan" card and the dialog it opens with each way to start another plan. */
export function NewShotPlanDialog({
  projectName,
  sceneId,
  sceneHeading,
}: {
  projectName: string;
  sceneId: string;
  sceneHeading: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <MediaCardCreateTile label='New shot plan' />
      </DialogTrigger>
      <DialogContent className='sm:max-w-[820px]'>
        <DialogHeader>
          <DialogTitle>New shot plan</DialogTitle>
          <DialogDescription>
            Copy a request into Claude or Codex. Studio updates while your agent works.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ShotPlanStartChoicesForScene
            projectName={projectName}
            sceneId={sceneId}
            sceneHeading={sceneHeading}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ShotPlanStartChoicesForScene({
  projectName,
  sceneId,
  sceneHeading,
}: {
  projectName: string;
  sceneId: string;
  sceneHeading: string;
}) {
  const { hasBeats, error, retry } = useSceneHasBeats(projectName, sceneId);
  if (error) {
    return (
      <div className='flex flex-col items-start gap-3'>
        <p className='text-sm text-destructive'>{error}</p>
        <Button type='button' variant='outline' size='sm' onClick={retry}>
          Retry
        </Button>
      </div>
    );
  }
  if (hasBeats === null) {
    return <p className='text-sm text-muted-foreground'>Loading Scene Beats...</p>;
  }
  return <AgentRequestChoices choices={shotPlanStartChoices(sceneHeading, hasBeats)} />;
}
