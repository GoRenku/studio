import type { ReactNode } from 'react';
import type { ScreenplayAnalysisBeatRole } from '@gorenku/studio-core/client';
import {
  formatMinutes,
  formatPositionIn,
  minuteAt,
  roundPercent,
  sceneName,
} from './story-arc-format';
import { questionsOpenAt, type StoryArcLookup } from './story-arc-lookup';
import { storyArcNoteCopy } from './story-arc-note-copy';
import {
  BEAT_DESCRIPTIONS,
  DEFAULT_BEAT_LABELS,
  STORY_LINE_LEVEL_LABELS,
  VALUE_CHARGE_LABELS,
} from './story-structure-labels';

export type StoryArcDetail =
  | { kind: 'scene'; sceneId: string }
  | { kind: 'beat'; key: ScreenplayAnalysisBeatRole }
  | { kind: 'question'; key: string }
  | { kind: 'note'; index: number };

/** What the pointer or the picked note is on, in words, in a box that keeps one size. */
export function StoryArcHoverDetail({ detail, lookup }: { detail: StoryArcDetail | null; lookup: StoryArcLookup }) {
  return (
    <div className='mt-8 h-[232px] overflow-hidden rounded-lg border border-border/50 bg-background/40 px-5 py-4 text-[13px] leading-[22px] text-foreground/90' aria-live='polite'>
      {detail ? DETAIL_VIEWS[detail.kind](detail as never, lookup) : (
        <Quiet>Point at a scene, beat or question.</Quiet>
      )}
    </div>
  );
}

type DetailViews = {
  [TKind in StoryArcDetail['kind']]: (detail: Extract<StoryArcDetail, { kind: TKind }>, lookup: StoryArcLookup) => ReactNode;
};

const DETAIL_VIEWS: DetailViews = {
  scene: ({ sceneId }, lookup) => <SceneDetail sceneId={sceneId} lookup={lookup} />,
  beat: ({ key }, lookup) => <BeatDetail beatKey={key} lookup={lookup} />,
  question: ({ key }, lookup) => <QuestionDetail questionKey={key} lookup={lookup} />,
  note: ({ index }, lookup) => {
    const note = lookup.timeline.notes[index];
    return note ? <p className='line-clamp-5'><b>{index + 1}.</b> {storyArcNoteCopy(note, lookup).text}</p> : null;
  },
};

function Quiet({ children }: { children: ReactNode }) {
  return <span className='text-muted-foreground'>{children}</span>;
}

function SceneDetail({ sceneId, lookup }: { sceneId: string; lookup: StoryArcLookup }) {
  const scene = lookup.sceneById.get(sceneId);
  const placed = lookup.timelineSceneById.get(sceneId);
  const analysis = lookup.sceneAnalysisById.get(sceneId);
  if (!scene || !placed) return null;
  const { estimatedMinutes, storyLine } = lookup.timeline;
  const end = placed.startPercent + placed.widthPercent;
  const raised = lookup.analysis.audienceQuestions.filter((question) => question.raisedInSceneId === sceneId);
  const answered = lookup.analysis.audienceQuestions.filter((question) => question.answeredInSceneId === sceneId);
  const stillOpen = questionsOpenAt(lookup, placed.startPercent + placed.widthPercent / 2)
    .filter((question) => question.raisedInSceneId !== sceneId && question.answeredInSceneId !== sceneId);
  return (
    <div>
      <p className='truncate'>
        <b className='capitalize'>{sceneName(scene)}</b> · {scene.heading}{' '}
        <Quiet>· {roundPercent(placed.startPercent)}–{roundPercent(end)}%, minutes {minuteAt(placed.startPercent, estimatedMinutes)}–{minuteAt(end, estimatedMinutes)}</Quiet>
      </p>
      <div className='mt-1.5 grid grid-cols-2 gap-8'>
        <div>
          {analysis ? (
            <>
              <p>
                {analysis.turn.before === analysis.turn.after ? (
                  <><b className='text-muted-foreground'>Nothing changes:</b> {analysis.turn.valueAtStake} stays {VALUE_CHARGE_LABELS[analysis.turn.after]}.</>
                ) : (
                  <><b>{analysis.turn.valueAtStake}</b> goes from {VALUE_CHARGE_LABELS[analysis.turn.before]} to {VALUE_CHARGE_LABELS[analysis.turn.after]}.</>
                )}{' '}
                {analysis.turn.reason}
              </p>
              {analysis.conflict ? <p><Quiet>Conflict:</Quiet> {analysis.conflict}</p> : null}
            </>
          ) : (
            <p><Quiet>Added after the analysis, so it has not been analysed yet.</Quiet></p>
          )}
        </div>
        <div>
          {analysis ? (
            <p>
              <Quiet>Story line:</Quiet> {STORY_LINE_LEVEL_LABELS[analysis.storyLineLevel]}, “{storyLine.levelNames[analysis.storyLineLevel]}”
            </p>
          ) : null}
          {raised.length > 0 ? <p><Quiet>Raises:</Quiet> {raised.map((question) => question.question).join(' · ')}</p> : null}
          {answered.length > 0 ? <p><Quiet>Answers:</Quiet> {answered.map((question) => question.question).join(' · ')}</p> : null}
        </div>
      </div>
      <p className='mt-1.5'>
        <Quiet>Still open ({stillOpen.length}):</Quiet>{' '}
        {stillOpen.length === 0 ? 'none' : stillOpen.map((question, index) => (
          <span key={question.key}>
            {index > 0 ? ' · ' : ''}
            {question.isMain ? <b>{question.question}</b> : question.question}
          </span>
        ))}
      </p>
    </div>
  );
}

function BeatDetail({ beatKey, lookup }: { beatKey: ScreenplayAnalysisBeatRole; lookup: StoryArcLookup }) {
  const beat = lookup.beatByKey.get(beatKey);
  if (!beat) return null;
  const { estimatedMinutes } = lookup.timeline;
  const range = `${beat.usualRange.startPercent}–${beat.usualRange.endPercent}%`;
  return (
    <div>
      <p className='truncate'><b>{DEFAULT_BEAT_LABELS[beatKey]}</b>: {BEAT_DESCRIPTIONS[beatKey]}</p>
      {beat.sceneId && beat.positionPercent !== null ? (
        <p>
          Here: {sceneName(lookup.sceneById.get(beat.sceneId))}, {formatPositionIn(beat.positionPercent, estimatedMinutes)}.{' '}
          {beat.offsetMinutes === 0 ? `Inside the usual range of ${range}.` : (
            <b className='text-(--story-arc-worse)'>
              About {formatMinutes(Math.abs(beat.offsetMinutes))} {beat.offsetMinutes > 0 ? 'later' : 'earlier'} than the usual range of {range}.
            </b>
          )}
        </p>
      ) : (
        <p>No scene is marked for this beat. Its usual range is {range}.</p>
      )}
      {lookup.keyBeatByKey.get(beatKey)?.synopsis ? (
        <p className='line-clamp-2'><Quiet>Why here:</Quiet> {lookup.keyBeatByKey.get(beatKey)!.synopsis}</p>
      ) : null}
      <p className='truncate'><Quiet>Usual range: {beat.usualRange.source}</Quiet></p>
    </div>
  );
}

function QuestionDetail({ questionKey, lookup }: { questionKey: string; lookup: StoryArcLookup }) {
  const question = lookup.questionByKey.get(questionKey);
  const placed = lookup.timelineQuestionByKey.get(questionKey);
  if (!question || !placed) return null;
  const { estimatedMinutes } = lookup.timeline;
  const answering = question.answeredInSceneId ? lookup.timelineSceneById.get(question.answeredInSceneId) : undefined;
  return (
    <div>
      <p><b>{question.isMain ? 'Main question' : 'Question'}:</b> {question.question}</p>
      <p>
        <Quiet>
          Raised in {sceneName(lookup.sceneById.get(question.raisedInSceneId))} ({formatPositionIn(placed.startPercent, estimatedMinutes)}) ·{' '}
        </Quiet>
        {answering ? (
          <Quiet>answered in {sceneName(lookup.sceneById.get(answering.sceneId))} ({formatPositionIn(answering.startPercent, estimatedMinutes)})</Quiet>
        ) : (
          <b className='text-(--story-arc-worse)'>never answered</b>
        )}
      </p>
      {question.answer ? <p className='line-clamp-2'>{question.answer}</p> : null}
    </div>
  );
}
