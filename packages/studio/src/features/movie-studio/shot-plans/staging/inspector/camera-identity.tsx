import { useState } from 'react';
import type { StagingCamera } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { cameraUses, deleteCamera, duplicateCamera, renameCamera } from '../edits/camera-edits';
import { InspectorField, type InspectorContext } from './inspector-parts';

/** A camera's name, and copying or deleting it. */
export function CameraIdentity({ context, camera }: { context: InspectorContext; camera: StagingCamera }) {
  const { live, state, edit, select } = context;
  const uses = cameraUses(live.staging, camera.key);
  const reason = deleteBlocker(uses, live.staging.cameras.length);
  const duplicate = () => {
    const pose = state.cameras.get(camera.key)!;
    const copied = duplicateCamera(live.staging, camera.key, pose);
    edit(copied.staging);
    select({ kind: 'camera', key: copied.cameraKey });
  };
  return (
    <InspectorField label='Name'>
      <CameraName key={camera.key} label={camera.label} onRename={(label) => edit(renameCamera(live.staging, camera.key, label))} />
      <div className='flex flex-wrap items-center gap-2'>
        <Button variant='outline' size='sm' onClick={duplicate}>Duplicate</Button>
        <Button variant='outline' size='sm' disabled={Boolean(reason)} onClick={() => { edit(deleteCamera(live.staging, camera.key)); select(null); }}>
          Delete camera
        </Button>
        {reason ? <span className='text-[11px] text-muted-foreground'>{reason}</span> : null}
      </div>
    </InspectorField>
  );
}

function CameraName({ label, onRename }: { label: string; onRename(label: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? label;
  const commit = () => {
    if (value.trim() && value.trim() !== label) onRename(value);
    setDraft(null);
  };
  return (
    <Input
      aria-label='Camera name'
      value={value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') setDraft(null);
      }}
      className='h-8 text-sm'
    />
  );
}

function deleteBlocker(uses: { cuts: number; looks: number }, cameraCount: number): string | null {
  if (uses.cuts > 0) return `Used by ${uses.cuts} ${uses.cuts === 1 ? 'cut' : 'cuts'}. Cut to another camera first.`;
  if (uses.looks > 0) return `${uses.looks === 1 ? 'A figure looks' : 'Figures look'} at this camera.`;
  if (cameraCount <= 1) return 'A staging needs at least one camera.';
  return null;
}
