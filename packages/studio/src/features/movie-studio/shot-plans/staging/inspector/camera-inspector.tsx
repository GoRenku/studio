import type { StagingCamera, StagingCameraMark } from '@gorenku/studio-core/client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { formatTime } from '../staging-time';
import { removeCameraMark, removeCut, cutToCamera, setCameraFields, setFollowFields, startCameraMove, type FollowFields } from '../staging-edits';
import { InspectorField, InspectorHeader, InspectorSlider, MarksList, PlayheadNote, type InspectorContext } from './inspector-parts';
import { targetLabel } from './target-options';

export function CameraInspector({ context, cameraKey }: { context: InspectorContext; cameraKey: string }) {
  const { live, state, frame, edit, checkpoint, seek } = context;
  const rate = live.staging.frameRate;
  const camera = live.staging.cameras.find((entry) => entry.key === cameraKey);
  const pose = state.cameras.get(cameraKey);
  if (!camera || !pose) return null;
  const onAir = state.cutCamera === cameraKey;
  const ranges = onAirRanges(live.staging.cuts, live.staging.frameCount, cameraKey);
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={camera.label} note={camera.placement.kind === 'follow' ? `Follows ${camera.placement.subjects.map((subject) => targetLabel(live, subject)).join(' and ')}` : 'Fixed camera'}>
        {onAir ? <Badge className='bg-red-600 text-white hover:bg-red-600'>On air</Badge> : null}
      </InspectorHeader>
      <InspectorSlider
        label='Lens'
        value={Math.round(pose.lens)}
        min={12}
        max={200}
        step={1}
        format={(value) => `${value} mm`}
        onBegin={checkpoint}
        onChange={(value) => edit(setCameraFields(live.staging, cameraKey, frame, { lens: value }), { record: false })}
      />
      {camera.placement.kind === 'fixed' ? <FixedCameraFields context={context} camera={camera} /> : <FollowCameraFields context={context} camera={camera} />}
      <InspectorField label='Cuts'>
        <Button variant='outline' size='sm' disabled={onAir && live.staging.cuts.some((cut) => cut.frame === frame)} onClick={() => edit(cutToCamera(live.staging, cameraKey, frame))}>
          Cut to this camera at {formatTime(frame, rate)}
        </Button>
        {ranges.length > 0 ? (
          <ul className='flex flex-col gap-0.5 text-xs'>
            {ranges.map((range) => (
              <li key={range.cutId} className='flex items-center gap-2'>
                <Button variant='ghost' size='sm' className='h-7 flex-1 justify-start px-1.5 font-normal tabular-nums' onClick={() => seek(range.start)}>
                  On air {formatTime(range.start, rate)} – {formatTime(range.end, rate)}
                </Button>
                {range.start > 0 ? (
                  <Button variant='ghost' size='sm' className='h-7 px-1.5 text-muted-foreground' onClick={() => edit(removeCut(live.staging, range.cutId))}>Remove cut</Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <p className='text-[11px] text-muted-foreground'>Not on air yet.</p>}
      </InspectorField>
    </div>
  );
}

function FixedCameraFields({ context, camera }: { context: InspectorContext; camera: StagingCamera }) {
  const { live, state, frame, edit, checkpoint, seek } = context;
  const rate = live.staging.frameRate;
  const pose = state.cameras.get(camera.key)!;
  const markHere = camera.marks.find((mark) => mark.frame === frame);
  const moving = camera.marks.length > 0;
  return (
    <>
      <InspectorSlider
        label='Height'
        value={pose.position[1]}
        min={0.2}
        max={8}
        step={0.05}
        format={(value) => `${value.toFixed(2)} m`}
        onBegin={checkpoint}
        onChange={(value) => edit(setCameraFields(live.staging, camera.key, frame, { position: [pose.position[0], value, pose.position[2]] }), { record: false })}
      />
      <InspectorSlider
        label='Aim height'
        value={pose.aim[1]}
        min={0}
        max={6}
        step={0.05}
        format={(value) => `${value.toFixed(2)} m`}
        onBegin={checkpoint}
        onChange={(value) => edit(setCameraFields(live.staging, camera.key, frame, { aim: [pose.aim[0], value, pose.aim[2]] }), { record: false })}
      />
      <InspectorField label='Camera move'>
        {moving ? <PlayheadNote editing={Boolean(markHere)} frame={frame} rate={rate} /> : (
          <p className='text-[11px] text-muted-foreground'>Drag the camera in the set view to place it. Start a move to travel between camera marks.</p>
        )}
        <Button variant='outline' size='sm' disabled={Boolean(markHere)} onClick={() => edit(startCameraMove(live.staging, camera.key, frame, pose))}>
          {moving ? `Hold this view at ${formatTime(frame, rate)}` : `Start a move at ${formatTime(frame, rate)}`}
        </Button>
      </InspectorField>
      <MarksList
        marks={camera.marks.map((mark) => ({ id: mark.id, frame: mark.frame, summary: describeCameraMark(mark), hasCue: Boolean(mark.cue), removable: true }))}
        current={frame}
        rate={rate}
        onSeek={seek}
        onRemove={(markId) => edit(removeCameraMark(live.staging, camera.key, markId))}
      />
    </>
  );
}

function FollowCameraFields({ context, camera }: { context: InspectorContext; camera: StagingCamera }) {
  const { live, edit, checkpoint } = context;
  if (camera.placement.kind !== 'follow') return null;
  const placement = camera.placement;
  const slider = (field: keyof FollowFields, label: string, min: number, max: number, unit: string) => (
    <InspectorSlider
      key={field}
      label={label}
      value={placement[field]}
      min={min}
      max={max}
      step={unit === '°' ? 1 : 0.05}
      format={(value) => unit === '°' ? `${Math.round(value)}°` : `${value.toFixed(2)} ${unit}`}
      onBegin={checkpoint}
      onChange={(value) => edit(setFollowFields(live.staging, camera.key, { [field]: value }), { record: false })}
    />
  );
  return (
    <>
      {slider('distance', 'Distance', 0.5, 25, 'm')}
      {slider('height', 'Height', 0.2, 12, 'm')}
      {slider('aimHeight', 'Aim height', 0, 4, 'm')}
      {slider('lookAhead', 'Look ahead', -5, 5, 'm')}
      {slider('heading', 'Heading', -180, 180, '°')}
    </>
  );
}

function describeCameraMark(mark: StagingCameraMark): string {
  const parts = [mark.position ? 'place' : null, mark.aim ? 'aim' : null, mark.lens !== undefined ? `${Math.round(mark.lens)} mm` : null, mark.cue ? `“${mark.cue}”` : null];
  return parts.filter(Boolean).join(' · ') || 'camera mark';
}

function onAirRanges(cuts: Array<{ id: string; frame: number; camera: string }>, frameCount: number, cameraKey: string) {
  return cuts.flatMap((cut, index) => cut.camera === cameraKey
    ? [{ cutId: cut.id, start: cut.frame, end: cuts[index + 1]?.frame ?? frameCount }]
    : []);
}
