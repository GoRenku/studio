import type { StagingObjectMark } from '@gorenku/studio-core/client';
import { DEGREES } from '../scene/motion-math';
import { stageObjects } from '../scene/staging-entities';
import { editFrame, makeObjectMarkTheStart, removeObjectMark, setObjectMarkFields } from '../staging-edits';
import { CueField, EditMoment, InspectorHeader, InspectorSlider, MarksList, type InspectorContext } from './inspector-parts';

/** A Prop or a dressing piece, including image cards. */
export function ObjectInspector({ context, objectKey }: { context: InspectorContext; objectKey: string }) {
  const { live, state, frame, edit, checkpoint, seek } = context;
  const rate = live.staging.frameRate;
  const object = stageObjects(live).find((entry) => entry.key === objectKey);
  const pose = state.objects.get(objectKey);
  if (!object || !pose) return null;
  const card = object.kind === 'dressing' && Boolean(live.staging.dressing.find((entry) => `dressing:${entry.key}` === objectKey)?.imageCard);
  const target = object.marks.find((mark) => mark.frame === editFrame(object.marks, frame));
  const change = (fields: Partial<Omit<StagingObjectMark, 'id' | 'frame'>>, record = true) =>
    edit(setObjectMarkFields(live.staging, objectKey, frame, fields), { record });
  const note = object.kind === 'prop' ? 'Prop · same stand-in in every scene' : card ? 'Image card · this plan only' : 'Dressing · this plan only';
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={object.label} note={note} />
      <EditMoment marks={object.marks} frame={frame} rate={rate} onMakeStart={(markId) => edit(makeObjectMarkTheStart(live.staging, objectKey, markId))} />
      <InspectorSlider
        label='Height'
        value={pose.position[1]}
        min={0}
        max={4}
        step={0.01}
        format={(value) => `${value.toFixed(2)} m`}
        onBegin={checkpoint}
        onChange={(value) => change({ position: [pose.position[0], value, pose.position[2]] }, false)}
      />
      <InspectorSlider
        label='Turn'
        value={Math.round(pose.yaw / DEGREES)}
        min={-180}
        max={180}
        step={5}
        format={(value) => `${value}°`}
        onBegin={checkpoint}
        onChange={(value) => change({ yaw: value }, false)}
      />
      {card ? (
        <InspectorSlider
          label='Unrolled'
          value={pose.unroll}
          min={0}
          max={1}
          step={0.01}
          format={(value) => `${Math.round(value * 100)}%`}
          onBegin={checkpoint}
          onChange={(value) => change({ unroll: value }, false)}
        />
      ) : null}
      <CueField value={target?.cue ?? ''} onBegin={checkpoint} onChange={(cue) => change({ cue }, false)} />
      <MarksList
        marks={object.marks.map((mark, index) => ({
          id: mark.id,
          frame: mark.frame,
          summary: [mark.position ? 'move here' : null, mark.yaw !== undefined ? `turn ${mark.yaw}°` : null,
            mark.unroll !== undefined ? `unroll ${Math.round(mark.unroll * 100)}%` : null, mark.cue ? `“${mark.cue}”` : null]
            .filter(Boolean).join(' · ') || 'mark',
          hasCue: Boolean(mark.cue),
          removable: index > 0,
        }))}
        current={frame}
        rate={rate}
        onSeek={seek}
        onRemove={(markId) => edit(removeObjectMark(live.staging, objectKey, markId))}
      />
    </div>
  );
}
