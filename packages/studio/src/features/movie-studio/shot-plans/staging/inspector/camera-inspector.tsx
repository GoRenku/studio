import type { StagingCamera } from '@gorenku/studio-core/client';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { formatTime } from '../staging-time';
import { setCameraFields, setFollowFields, type FollowFields } from '../staging-edits';
import { cutToCamera } from '../edits/cut-edits';
import { addCoverageFrom, filmsAt } from '../edits/coverage-edits';
import { cameraMoves } from '../edits/camera-move-edits';
import { CameraIdentity } from './camera-identity';
import { atHeight, cameraAim, withPan, withTilt } from '../edits/camera-aim';
import { InspectorHeader, InspectorSlider, type InspectorContext } from './inspector-parts';
import { targetLabel } from './target-options';

export function CameraInspector({ context, cameraKey }: { context: InspectorContext; cameraKey: string }) {
  const { live, state, frame, edit, checkpoint } = context;
  const rate = live.staging.frameRate;
  const camera = live.staging.cameras.find((entry) => entry.key === cameraKey);
  const pose = state.cameras.get(cameraKey);
  if (!camera || !pose) return null;
  const onAir = state.cutCamera === cameraKey;
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={camera.label} note={camera.placement.kind === 'follow' ? `Follows ${camera.placement.subjects.map((subject) => targetLabel(live, subject)).join(' and ')}` : 'Fixed camera'}>
        {onAir ? <Badge className='bg-red-600 text-white hover:bg-red-600'>On air</Badge> : null}
      </InspectorHeader>
      <CameraIdentity context={context} camera={camera} />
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
      <div className='flex flex-col gap-2'>
        <Button variant='outline' size='sm' disabled={onAir && live.staging.cuts.some((cut) => cut.frame === frame)} onClick={() => edit(cutToCamera(live.staging, cameraKey, frame))}>
          Cut to this camera at {formatTime(frame, rate)}
        </Button>
        <Button variant='outline' size='sm' disabled={filmsAt(live.staging, cameraKey, frame)} onClick={() => edit(addCoverageFrom(live.staging, cameraKey, frame))}>
          Add coverage from {formatTime(frame, rate)}
        </Button>
      </div>
    </div>
  );
}

function FixedCameraFields({ context, camera }: { context: InspectorContext; camera: StagingCamera }) {
  const { live, state, frame, edit, checkpoint } = context;
  const rate = live.staging.frameRate;
  const pose = state.cameras.get(camera.key)!;
  const aim = cameraAim(pose);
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
        onChange={(value) => edit(setCameraFields(live.staging, camera.key, frame, atHeight(pose, value)), { record: false })}
      />
      <InspectorSlider
        label='Pan'
        value={Math.round(aim.pan)}
        min={-180}
        max={180}
        step={1}
        format={(value) => `${Math.round(value)}°`}
        onBegin={checkpoint}
        onChange={(value) => edit(setCameraFields(live.staging, camera.key, frame, withPan(pose, value)), { record: false })}
      />
      <InspectorSlider
        label='Tilt'
        value={Math.round(aim.tilt)}
        min={-80}
        max={80}
        step={1}
        format={(value) => `${Math.round(value)}°${value < 0 ? ' down' : value > 0 ? ' up' : ' level'}`}
        onBegin={checkpoint}
        onChange={(value) => edit(setCameraFields(live.staging, camera.key, frame, withTilt(pose, value)), { record: false })}
      />
      <CameraMoveNote camera={camera} frame={frame} rate={rate} />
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

/**
 * Once a camera has marks, changing it adds or edits the mark at the
 * playhead instead of moving the whole camera, so the panel says so.
 */
function CameraMoveNote({ camera, frame, rate }: { camera: StagingCamera; frame: number; rate: { numerator: number; denominator: number } }) {
  if (camera.marks.length === 0) return null;
  const time = formatTime(frame, rate);
  const text = cameraMoves(camera).length === 0
    ? `A move starts at ${formatTime(camera.marks[0]!.frame, rate)}. Change the camera at a later moment to set where it goes.`
    : `This camera moves. Changing it at ${time} ${camera.marks.some((mark) => mark.frame === frame) ? 'changes its mark' : 'adds a mark'} there.`;
  return <p className='rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-muted-foreground'>{text}</p>;
}
