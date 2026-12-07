import { useMemo, useRef, useState, type PointerEvent } from 'react';
import type {
  ScreenplayAnalysis,
  ScreenplayAnalysisBeatRole,
  StoryArcNote,
  StoryArcSpan,
  StoryArcTimeline,
} from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/collapsible';
import type { StoryArcResourceResponse } from '@/services/studio-project-contracts';
import { StoryArcActsLane } from './story-arc-acts-lane';
import { StoryArcBeatsLane } from './story-arc-beats-lane';
import { StoryArcEmptyState } from './story-arc-empty-state';
import { formatShortMinutes } from './story-arc-format';
import { StoryArcHoverDetail, type StoryArcDetail } from './story-arc-hover-detail';
import { StoryArcLegend } from './story-arc-legend';
import { buildStoryArcLookup, timelineSceneAt, type StoryArcLookup } from './story-arc-lookup';
import { StoryArcNotesLane } from './story-arc-notes-lane';
import { StoryArcNotesList } from './story-arc-notes-list';
import { StoryArcPositionAxis } from './story-arc-position-axis';
import { StoryArcQuestionBarsLane } from './story-arc-question-bars-lane';
import { StoryArcQuestionCountLane } from './story-arc-question-count-lane';
import { STORY_ARC_LABEL_WIDTH_PX, pointerPercent, pointStyle, spanStyle } from './story-arc-scale';
import { StoryArcSceneAnalysisDialog } from './story-arc-scene-analysis-dialog';
import { StoryArcScenesLane } from './story-arc-scenes-lane';
import { StoryArcStoryLineLane } from './story-arc-story-line-lane';
import { useStoryArcPlotWidth } from './use-story-arc-width';

interface StoryArcChartProps {
  resource: StoryArcResourceResponse;
}

/** What a picked note, beat or question highlights across every lane. */
interface StoryArcFocus {
  span: StoryArcSpan | null;
  noteIndex: number | null;
  beatKey: ScreenplayAnalysisBeatRole | null;
  questionKey: string | null;
}

const NO_FOCUS: StoryArcFocus = { span: null, noteIndex: null, beatKey: null, questionKey: null };

export function StoryArcChart({ resource }: StoryArcChartProps) {
  if (!resource.activeAnalysis || !resource.timeline) {
    return <StoryArcEmptyState sceneCount={resource.scenes.length} />;
  }
  return <StoryArcDiagram resource={resource} analysis={resource.activeAnalysis} timeline={resource.timeline} />;
}

function StoryArcDiagram({
  resource,
  analysis,
  timeline,
}: {
  resource: StoryArcResourceResponse;
  analysis: ScreenplayAnalysis;
  timeline: StoryArcTimeline;
}) {
  const lookup = useMemo(() => buildStoryArcLookup(resource, analysis, timeline), [resource, analysis, timeline]);
  const lanes = useRef<HTMLDivElement>(null);
  const plotWidth = useStoryArcPlotWidth(lanes);
  const [detail, setDetail] = useState<StoryArcDetail | null>(null);
  const [focus, setFocus] = useState<StoryArcFocus>(NO_FOCUS);
  const [cursorPercent, setCursorPercent] = useState<number | null>(null);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [dialogSceneId, setDialogSceneId] = useState<string | null>(null);

  const pickNote = (index: number) => {
    const note = timeline.notes[index];
    if (!note) return;
    const target = noteTarget(note);
    setFocus({ ...NO_FOCUS, ...target.focus, span: note.span ?? null, noteIndex: index });
    if (target.focus.questionKey) setQuestionsOpen(true);
    setDetail(target.detail ?? { kind: 'note', index });
  };
  const pickBeat = (key: ScreenplayAnalysisBeatRole) => {
    const beat = lookup.beatByKey.get(key);
    const scene = beat?.sceneId ? lookup.timelineSceneById.get(beat.sceneId) : undefined;
    setFocus({ ...NO_FOCUS, beatKey: key, span: scene ? { startPercent: scene.startPercent, endPercent: scene.startPercent + scene.widthPercent } : null });
    setDetail({ kind: 'beat', key });
  };
  const pickQuestion = (key: string) => {
    const placed = lookup.timelineQuestionByKey.get(key);
    setFocus({ ...NO_FOCUS, questionKey: key, span: placed ? { startPercent: placed.startPercent, endPercent: placed.endPercent } : null });
    setDetail({ kind: 'question', key });
  };
  const pointAt = (event: PointerEvent<HTMLDivElement>) => {
    const percent = pointerPercent(event);
    setCursorPercent(percent);
    const nextDetail = pointedDetail(event.target, lookup, percent);
    if (nextDetail) setDetail(nextDetail);
  };

  return (
    <>
      <section className='rounded-(--radius-panel) border border-border/60 bg-gradient-to-b from-card/70 to-card/25 px-5 pb-7 pt-6 shadow-sm ring-1 ring-inset ring-foreground/[0.03] sm:px-8'>
        <div className='mb-6 flex items-center justify-between gap-4'>
          <p className='text-[13px] text-muted-foreground'>
            {timeline.scenes.length} scenes · about {formatShortMinutes(timeline.estimatedMinutes)}
          </p>
          <StoryArcLegend />
        </div>
        <div ref={lanes} className='relative' onPointerMove={pointAt} onPointerLeave={() => setCursorPercent(null)}>
          <StoryArcNotesLane notes={timeline.notes} plotWidth={plotWidth} focusedNoteIndex={focus.noteIndex} onPickNote={pickNote} />
          <div className='mt-2'>
            <StoryArcActsLane acts={timeline.acts} plotWidth={plotWidth} />
          </div>
          <div className='mt-6'>
            <StoryArcBeatsLane beats={timeline.beats} plotWidth={plotWidth} focusedBeat={focus.beatKey} onPickBeat={pickBeat} />
          </div>
          <div className='mt-10'>
            <StoryArcStoryLineLane timeline={timeline} />
          </div>
          <div className='mt-10'>
            <StoryArcQuestionCountLane timeline={timeline} />
          </div>
          <Collapsible open={questionsOpen} onOpenChange={setQuestionsOpen}>
            <div className='mt-4 flex' style={{ paddingLeft: STORY_ARC_LABEL_WIDTH_PX }}>
              <CollapsibleTrigger asChild>
                <Button type='button' variant='outline' size='sm' className='h-7 rounded-full px-3.5 text-[12.5px]'>
                  {questionsOpen ? 'Hide the questions ▴' : `Show the ${timeline.questions.length} questions ▾`}
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className='mt-3'>
              <StoryArcQuestionBarsLane lookup={lookup} plotWidth={plotWidth} focusedQuestion={focus.questionKey} onPickQuestion={pickQuestion} />
            </CollapsibleContent>
          </Collapsible>
          <div className='mt-10'>
            <StoryArcScenesLane
              lookup={lookup}
              selectedSceneId={dialogSceneId}
              onFocusScene={(sceneId) => setDetail({ kind: 'scene', sceneId })}
              onOpenScene={setDialogSceneId}
            />
          </div>
          <StoryArcPositionAxis estimatedMinutes={timeline.estimatedMinutes} />
          <PlotOverlay span={focus.span} cursorPercent={cursorPercent} />
        </div>
        <StoryArcHoverDetail detail={detail} lookup={lookup} />
        <StoryArcNotesList lookup={lookup} focusedNoteIndex={focus.noteIndex} onPickNote={pickNote} />
      </section>

      {analysis.summary ? <AnalysisSummary summary={analysis.summary} /> : null}

      <StoryArcSceneAnalysisDialog
        sceneId={dialogSceneId}
        onClose={() => setDialogSceneId(null)}
        lookup={lookup}
      />
    </>
  );
}

/** The detail a note points at, and what it highlights besides its span. */
function noteTarget(note: StoryArcNote): { focus: Partial<StoryArcFocus>; detail?: StoryArcDetail } {
  switch (note.kind) {
    case 'beatOutsideRange':
      return { focus: { beatKey: note.beat }, detail: { kind: 'beat', key: note.beat } };
    case 'questionNeverAnswered':
    case 'mainQuestionAnswered':
      return { focus: { questionKey: note.questionKey }, detail: { kind: 'question', key: note.questionKey } };
    case 'storyLineReachesWorst':
      return { focus: {}, detail: { kind: 'scene', sceneId: note.sceneId } };
    default:
      return { focus: {} };
  }
}

/** A beat row or question bar under the pointer shows its own detail; anywhere else, the Scene there. */
function pointedDetail(target: EventTarget, lookup: StoryArcLookup, percent: number | null): StoryArcDetail | null {
  const element = target instanceof Element ? target.closest<HTMLElement>('[data-beat-key],[data-question-key]') : null;
  const beatKey = element?.dataset.beatKey as ScreenplayAnalysisBeatRole | undefined;
  if (beatKey) return { kind: 'beat', key: beatKey };
  if (element?.dataset.questionKey) return { kind: 'question', key: element.dataset.questionKey };
  const scene = percent === null ? undefined : timelineSceneAt(lookup, percent);
  return scene ? { kind: 'scene', sceneId: scene.sceneId } : null;
}

/** The highlighted span and the pointer's cursor line, drawn through every lane. */
function PlotOverlay({ span, cursorPercent }: { span: StoryArcSpan | null; cursorPercent: number | null }) {
  return (
    <div className='pointer-events-none absolute inset-y-0 right-0' style={{ left: STORY_ARC_LABEL_WIDTH_PX }} aria-hidden='true'>
      {span ? (
        <div className='absolute inset-y-0 min-w-[3px] bg-primary/[0.07]' style={spanStyle(span.startPercent, span.endPercent)} />
      ) : null}
      {cursorPercent === null ? null : (
        <div className='absolute inset-y-0 w-px bg-foreground/30' style={pointStyle(cursorPercent)} />
      )}
    </div>
  );
}

function AnalysisSummary({ summary }: { summary: string }) {
  return (
    <section className='rounded-(--radius-panel) border border-border/60 bg-gradient-to-b from-card/70 to-card/25 shadow-sm ring-1 ring-inset ring-foreground/[0.03]'>
      <div className='grid gap-5 px-6 py-7 sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,200px)_minmax(0,1fr)] lg:gap-12'>
        <div className='lg:border-r lg:border-border/40 lg:pr-6'>
          <h4 className='text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground'>
            Analysis Summary
          </h4>
          <p className='mt-2 text-xs leading-5 text-muted-foreground/70'>
            The overall read on the screenplay&rsquo;s arc.
          </p>
        </div>
        <p className='max-w-[62ch] text-[0.9375rem] leading-8 text-foreground/85'>
          {summary}
        </p>
      </div>
    </section>
  );
}
