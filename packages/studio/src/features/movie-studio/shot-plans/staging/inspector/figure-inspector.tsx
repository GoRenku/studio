import { useState } from 'react';
import {
  CAST_STAND_IN_DETAILS,
  type CastStandIn,
  type CastStandInDetail,
  type StagingArmsPose,
  type StagingBodyPose,
  type StagingFigureMark,
  type StagingTorsoPose,
} from '@gorenku/studio-core/client';
import { Input } from '@/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import { DEGREES, wrapAngle } from '../scene/motion-math';
import { stageFigures, targetKey } from '../scene/staging-entities';
import { editFrame, makeFigureMarkTheStart, removeFigureMark, setExtraStandIn, setFigureMarkFields, type FigureMarkFields } from '../staging-edits';
import {
  CueField,
  InspectorField,
  InspectorHeader,
  InspectorSlider,
  MarksList,
  EditMoment,
  type InspectorContext,
} from './inspector-parts';
import { latestMark, targetLabel, targetOptions } from './target-options';
import { formatTime } from '../staging-time';

const BODY_LABELS: Record<StagingBodyPose, string> = { stand: 'Stand', sit: 'Sit', kneel: 'Kneel' };
const TORSO_LABELS: Record<StagingTorsoPose, string> = { upright: 'Upright', lean: 'Lean' };
const ARMS_LABELS: Record<StagingArmsPose, string> = {
  rest: 'Rest', point: 'Point', reach: 'Reach', raiseArm: 'Raise arm', gesture: 'Talking gesture', working: 'Hands working',
};
const DETAIL_LABELS: Record<CastStandInDetail, string> = {
  beard: 'Beard', goatee: 'Goatee', crown: 'Crown', apron: 'Apron', longHair: 'Long hair', hat: 'Hat', helmet: 'Helmet',
};
const NONE = 'none';
const FIXED_FACING = 'facing';

export function FigureInspector({ context, figureKey, writeCastStandIn }: {
  context: InspectorContext;
  figureKey: string;
  writeCastStandIn(castMemberId: string, standIn: CastStandIn): Promise<void>;
}) {
  const { live, state, frame, edit, checkpoint, seek } = context;
  const rate = live.staging.frameRate;
  const figure = stageFigures(live).find((entry) => entry.key === figureKey);
  const pose = state.figures.get(figureKey);
  if (!figure || !pose) return null;
  const target = figure.marks.find((mark) => mark.frame === editFrame(figure.marks, frame));
  const isStart = target === figure.marks[0];
  const change = (fields: FigureMarkFields, record = true) => edit(setFigureMarkFields(live.staging, figureKey, frame, fields), { record });
  const options = targetOptions(live, figureKey);
  const lookMark = latestMark(figure.marks, frame, (mark) => mark.lookAt !== undefined);
  const turnMark = latestMark(figure.marks, frame, (mark) => mark.facing !== undefined || mark.turnTo !== undefined);
  const firstPositionId = figure.marks.find((mark) => mark.position)?.id;
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={figure.label} note={figure.shared ? 'Cast Member · same stand-in in every scene' : 'Extra · this plan only'} />
      <EditMoment marks={figure.marks} frame={frame} rate={rate} onMakeStart={(markId) => edit(makeFigureMarkTheStart(live.staging, figureKey, markId))} />
      <InspectorField label='Body'>
        <ToggleGroup type='single' value={pose.body} onValueChange={(value) => value && change({ body: value as StagingBodyPose })} className='w-full'>
          {Object.entries(BODY_LABELS).map(([value, label]) => <ToggleGroupItem key={value} value={value} className='flex-1'>{label}</ToggleGroupItem>)}
        </ToggleGroup>
      </InspectorField>
      <InspectorField label='Torso'>
        <ToggleGroup type='single' value={pose.torsoPose} onValueChange={(value) => value && change({ torso: value as StagingTorsoPose })} className='w-full'>
          {Object.entries(TORSO_LABELS).map(([value, label]) => <ToggleGroupItem key={value} value={value} className='flex-1'>{label}</ToggleGroupItem>)}
        </ToggleGroup>
      </InspectorField>
      <InspectorField label='Arms'>
        <Select value={pose.arms} onValueChange={(value) => change({ arms: value as StagingArmsPose })}>
          <SelectTrigger className='h-8 text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(ARMS_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </InspectorField>
      <InspectorField label='Look at'>
        <Select
          value={lookMark?.lookAt ? targetKey(lookMark.lookAt) : NONE}
          onValueChange={(value) => change({ lookAt: value === NONE ? null : options.find((option) => option.value === value)!.ref })}
        >
          <SelectTrigger className='h-8 text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Nobody</SelectItem>
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </InspectorField>
      <InspectorField label='Turn to'>
        <Select
          value={turnMark?.turnTo ? targetKey(turnMark.turnTo) : FIXED_FACING}
          onValueChange={(value) => change(value === FIXED_FACING
            ? { facing: Math.round(wrapAngle(pose.facing) / DEGREES) }
            : { turnTo: options.find((option) => option.value === value)!.ref })}
        >
          <SelectTrigger className='h-8 text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={FIXED_FACING}>A fixed facing</SelectItem>
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </InspectorField>
      {turnMark?.turnTo ? null : (
        <InspectorSlider
          label='Facing'
          value={Math.round(wrapAngle(pose.facing) / DEGREES)}
          min={-180}
          max={180}
          step={5}
          format={(value) => `${value}°`}
          onBegin={checkpoint}
          onChange={(value) => change({ facing: value }, false)}
        />
      )}
      {target && !isStart ? (
        <InspectorSlider
          label='Change takes'
          value={target.blendFrames ?? Math.round(0.6 * rate.numerator / rate.denominator)}
          min={0}
          max={Math.round(4 * rate.numerator / rate.denominator)}
          step={1}
          format={(value) => formatTime(value, rate)}
          onBegin={checkpoint}
          onChange={(value) => change({ blendFrames: value }, false)}
        />
      ) : null}
      <CueField value={target?.cue ?? ''} onBegin={checkpoint} onChange={(cue) => change({ cue }, false)} />
      <MarksList
        marks={figure.marks.map((mark) => ({
          id: mark.id,
          frame: mark.frame,
          summary: describeFigureMark(context, mark),
          hasCue: Boolean(mark.cue),
          removable: mark.id !== firstPositionId,
        }))}
        current={frame}
        rate={rate}
        onSeek={seek}
        onRemove={(markId) => edit(removeFigureMark(live.staging, figureKey, markId))}
      />
      <StandInFields
        standIn={figure.standIn}
        shared={figure.shared}
        onCheckpoint={checkpoint}
        onChange={(standIn, record) => {
          if (figure.ref.kind === 'extra') edit(setExtraStandIn(live.staging, figure.ref.key, standIn), { record });
        }}
        onCommit={(standIn) => {
          if (figure.ref.kind === 'cast') void writeCastStandIn(figure.ref.castMemberId, standIn);
        }}
      />
    </div>
  );
}

function describeFigureMark(context: InspectorContext, mark: StagingFigureMark): string {
  const parts: string[] = [];
  if (mark.position) parts.push('walk here');
  if (mark.body) parts.push(BODY_LABELS[mark.body].toLowerCase());
  if (mark.torso) parts.push(TORSO_LABELS[mark.torso].toLowerCase());
  if (mark.arms) parts.push(ARMS_LABELS[mark.arms].toLowerCase());
  if (mark.lookAt !== undefined) parts.push(mark.lookAt ? `look at ${targetLabel(context.live, mark.lookAt)}` : 'look ahead');
  if (mark.turnTo) parts.push(`turn to ${targetLabel(context.live, mark.turnTo)}`);
  if (mark.facing !== undefined) parts.push(`face ${mark.facing}°`);
  if (mark.cue) parts.push(`“${mark.cue}”`);
  return parts.join(' · ') || 'mark';
}

/** Height, color and details of a stand-in. Cast stand-ins are shared and save when a change is done. */
function StandInFields({ standIn, shared, onCheckpoint, onChange, onCommit }: {
  standIn: CastStandIn;
  shared: boolean;
  onCheckpoint(): void;
  onChange(standIn: CastStandIn, record: boolean): void;
  onCommit(standIn: CastStandIn): void;
}) {
  const [height, setHeight] = useState<number | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const shownHeight = height ?? standIn.height;
  const commit = (next: CastStandIn) => (shared ? onCommit(next) : onChange(next, true));
  return (
    <section className='flex flex-col gap-3 border-t border-border pt-3'>
      <InspectorHeader title='Stand-in' note={shared ? 'Changes show in every scene with this Cast Member.' : undefined} />
      <InspectorSlider
        label='Height'
        value={shownHeight}
        min={0.9}
        max={2.3}
        step={0.01}
        format={(value) => `${value.toFixed(2)} m`}
        onBegin={() => (shared ? undefined : onCheckpoint())}
        onChange={(value) => (shared ? setHeight(value) : onChange({ ...standIn, height: value }, false))}
        onCommit={(value) => {
          setHeight(null);
          if (shared) onCommit({ ...standIn, height: value });
        }}
      />
      <InspectorField label='Color'>
        <Input
          type='color'
          value={(color ?? standIn.color).toLowerCase()}
          onChange={(event) => setColor(event.target.value.toUpperCase())}
          onBlur={() => {
            if (color && color !== standIn.color) commit({ ...standIn, color });
            setColor(null);
          }}
          className='h-8 w-16 cursor-pointer p-1'
          aria-label='Stand-in color'
        />
      </InspectorField>
      <InspectorField label='Details'>
        <ToggleGroup
          type='multiple'
          value={standIn.details}
          onValueChange={(values) => commit({ ...standIn, details: CAST_STAND_IN_DETAILS.filter((detail) => values.includes(detail)) })}
          className='flex-wrap'
        >
          {CAST_STAND_IN_DETAILS.map((detail) => <ToggleGroupItem key={detail} value={detail} className='h-7 px-2'>{DETAIL_LABELS[detail]}</ToggleGroupItem>)}
        </ToggleGroup>
      </InspectorField>
    </section>
  );
}
