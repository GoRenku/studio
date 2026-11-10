import { useState } from 'react';
import { stagingOnAirSpans } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { deleteCut, renameCut, setCutCamera } from '../edits/cut-edits';
import { formatTime } from '../staging-time';
import { InspectorField, InspectorHeader, type InspectorContext } from './inspector-parts';

/** The edit: the cut under the playhead, with its camera and name. */
export function EditInspector({ context }: { context: InspectorContext }) {
  const { live, frame, edit, seek } = context;
  const { staging } = live;
  const rate = staging.frameRate;
  const spans = stagingOnAirSpans(staging);
  const index = Math.max(0, spans.findIndex((span) => frame >= span.startFrame && frame < span.endFrame));
  const span = spans[index]!;
  const cut = staging.cuts[index]!;
  const cameraLabel = staging.cameras.find((camera) => camera.key === cut.camera)?.label ?? cut.camera;
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title='Edit' note='What the recording films, cut by cut.' />
      <InspectorField label={`Cut ${index + 1} of ${spans.length}`}>
        <Button variant='ghost' size='sm' className='h-7 justify-start px-1.5 font-normal tabular-nums' onClick={() => seek(span.startFrame)}>
          {formatTime(span.startFrame, rate)} – {formatTime(span.endFrame, rate)}
        </Button>
      </InspectorField>
      <InspectorField label='Camera'>
        <Select value={cut.camera} onValueChange={(camera) => edit(setCutCamera(staging, cut.id, camera))}>
          <SelectTrigger className='h-8 text-xs' aria-label='Camera'><SelectValue /></SelectTrigger>
          <SelectContent>
            {staging.cameras.map((camera) => <SelectItem key={camera.key} value={camera.key}>{camera.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </InspectorField>
      <InspectorField label='Name'>
        <CutName key={cut.id} name={cut.label ?? ''} placeholder={cameraLabel} onRename={(label) => edit(renameCut(staging, cut.id, label))} />
      </InspectorField>
      <div>
        <Button variant='outline' size='sm' disabled={index === 0} onClick={() => edit(deleteCut(staging, cut.id))}>Delete cut</Button>
        {index === 0 ? <p className='mt-1 text-[11px] text-muted-foreground'>The first cut starts the film; change its camera instead.</p> : null}
      </div>
    </div>
  );
}

function CutName({ name, placeholder, onRename }: { name: string; placeholder: string; onRename(label: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? name;
  const commit = () => {
    if (value.trim() !== name) onRename(value);
    setDraft(null);
  };
  return (
    <Input
      aria-label='Cut name'
      value={value}
      placeholder={placeholder}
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
