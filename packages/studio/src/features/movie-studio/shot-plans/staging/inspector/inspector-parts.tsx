import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { Slider } from '@/ui/slider';
import { Textarea } from '@/ui/textarea';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import type { StagePick } from '../scene/stage-world';
import type { StagingFrameState } from '../scene/staging-evaluation';
import { formatTime } from '../staging-time';

/** What every inspector receives: the staging at the playhead and the ways to change it. */
export interface InspectorContext {
  live: StudioResolvedStaging;
  state: StagingFrameState;
  frame: number;
  edit(next: ShotPlanStaging, options?: { record?: boolean }): void;
  checkpoint(): void;
  seek(frame: number): void;
  select(pick: StagePick | null): void;
}

export function InspectorHeader({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <header className='flex flex-col gap-0.5'>
      <div className='flex items-center gap-2'>
        <h3 className='min-w-0 flex-1 truncate text-sm font-semibold'>{title}</h3>
        {children}
      </div>
      {note ? <p className='text-[11px] text-muted-foreground'>{note}</p> : null}
    </header>
  );
}

export function InspectorField({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <div className='flex flex-col gap-1.5'>
      <div className='flex items-baseline justify-between text-[11px] text-muted-foreground'>
        <span className='font-medium uppercase tracking-wide'>{label}</span>
        {value ? <span className='tabular-nums'>{value}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** A slider that records one undo step per drag. */
export function InspectorSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format(value: number): string;
  onBegin(): void;
  onChange(value: number): void;
  onCommit?(value: number): void;
}) {
  return (
    <InspectorField label={props.label} value={props.format(props.value)}>
      <Slider
        appearance='compact'
        min={props.min}
        max={props.max}
        step={props.step}
        value={[props.value]}
        onPointerDown={props.onBegin}
        onValueChange={([value]) => props.onChange(value!)}
        onValueCommit={([value]) => props.onCommit?.(value!)}
        aria-label={props.label}
      />
    </InspectorField>
  );
}

/** The direction note of the mark at the playhead. Typing adds the mark when there is none. */
export function CueField({ value, onBegin, onChange }: { value: string; onBegin(): void; onChange(cue: string | undefined): void }) {
  return (
    <InspectorField label='Cue note'>
      <Textarea
        rows={2}
        value={value}
        placeholder='A direction note at this time'
        onFocus={onBegin}
        onChange={(event) => onChange(event.target.value.trim() ? event.target.value : undefined)}
        className='min-h-[52px] resize-none text-xs'
      />
    </InspectorField>
  );
}

export interface MarkRow {
  id: string;
  frame: number;
  summary: string;
  hasCue: boolean;
  removable: boolean;
}

export function MarksList({ marks, current, rate, onSeek, onRemove }: {
  marks: MarkRow[];
  current: number;
  rate: { numerator: number; denominator: number };
  onSeek(frame: number): void;
  onRemove(markId: string): void;
}) {
  if (marks.length === 0) return null;
  return (
    <InspectorField label='Marks'>
      <ol className='flex flex-col gap-0.5'>
        {marks.map((mark) => (
          <li key={mark.id} className='flex items-center gap-1'>
            <Button
              variant='ghost'
              size='sm'
              onClick={() => onSeek(mark.frame)}
              className={`h-7 min-w-0 flex-1 justify-start gap-2 px-1.5 text-xs font-normal ${mark.frame === current ? 'bg-primary/15 ring-1 ring-inset ring-primary/60' : ''}`}
            >
              <span className={`size-2 shrink-0 rotate-45 ${mark.hasCue ? 'bg-primary' : 'border border-muted-foreground'}`} />
              <span className='w-14 shrink-0 text-left tabular-nums text-muted-foreground'>{formatTime(mark.frame, rate)}</span>
              <span className='min-w-0 truncate text-left'>{mark.summary}</span>
            </Button>
            <Button
              variant='ghost'
              size='icon'
              className='size-7 shrink-0 text-muted-foreground'
              disabled={!mark.removable}
              onClick={() => onRemove(mark.id)}
              aria-label={`Remove the mark at ${formatTime(mark.frame, rate)}`}
            >
              <Trash2 className='size-3.5' />
            </Button>
          </li>
        ))}
      </ol>
    </InspectorField>
  );
}

/**
 * Says what an edit at the playhead does: set how it starts, change a later
 * mark (which can be made the start instead), or add a change at this time.
 */
export function EditMoment({ marks, frame, rate, onMakeStart }: {
  marks: ReadonlyArray<{ id: string; frame: number }>;
  frame: number;
  rate: { numerator: number; denominator: number };
  onMakeStart(markId: string): void;
}) {
  const first = marks[0];
  const markHere = marks.find((mark) => mark.frame === frame);
  if (!first || frame <= first.frame) {
    return <p className='rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-muted-foreground'>At the start of the shot</p>;
  }
  if (!markHere) {
    return (
      <p className='rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-muted-foreground'>
        At {formatTime(frame, rate)} · edits add a change here
      </p>
    );
  }
  return (
    <div className='flex items-center gap-2 rounded-md bg-primary/10 px-2 py-1 text-[11px]'>
      <span className='min-w-0 flex-1'>Change at {formatTime(frame, rate)}</span>
      <Button variant='outline' size='sm' className='h-6 px-2 text-[11px]' onClick={() => onMakeStart(markHere.id)}>
        Make this the start
      </Button>
    </div>
  );
}

/** Says whether a change at the playhead edits a camera mark or adds one. */
export function PlayheadNote({ editing, frame, rate }: { editing: boolean; frame: number; rate: { numerator: number; denominator: number } }) {
  return (
    <p className='rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-muted-foreground'>
      {editing ? `Changes edit the mark at ${formatTime(frame, rate)}.` : `Changes add a mark at ${formatTime(frame, rate)}.`}
    </p>
  );
}
