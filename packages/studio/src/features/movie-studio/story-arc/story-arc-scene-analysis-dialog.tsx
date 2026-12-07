import type { ReactNode } from 'react';
import {
  CheckCircle2,
  Lightbulb,
  Quote,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import type {
  AudienceQuestion,
  ScreenplaySceneAnalysis,
  SuggestedScene,
} from '@gorenku/studio-core/client';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import { cn } from '@/lib/utils';
import { sceneDisplayLabel } from '../screenplay/scene-label';
import type { StoryArcLookup } from './story-arc-lookup';
import { DEFAULT_BEAT_LABELS, STORY_LINE_LEVEL_LABELS, VALUE_CHARGE_LABELS } from './story-structure-labels';

interface StoryArcSceneAnalysisDialogProps {
  /** The Scene to show; null closes the dialog. */
  sceneId: string | null;
  onClose: () => void;
  lookup: StoryArcLookup;
}

export function StoryArcSceneAnalysisDialog({
  sceneId,
  onClose,
  lookup,
}: StoryArcSceneAnalysisDialogProps) {
  const scene = sceneId ? lookup.sceneById.get(sceneId) : undefined;
  const analysis = sceneId ? lookup.sceneAnalysisById.get(sceneId) : undefined;
  const actTitle = sceneId
    ? lookup.analysis.actSegments.find((segment) => segment.sceneIds.includes(sceneId))?.title
    : undefined;
  const relatedAdditions = sceneId ? findRelatedSuggestedSceneAdditions(lookup, sceneId) : [];

  return (
    <Dialog open={Boolean(sceneId)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className='max-h-[84vh] max-w-3xl gap-0 overflow-hidden p-0'>
        <DialogHeader className='gap-2 px-6 py-5'>
          <DialogDescription className='text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground'>
            {actTitle ?? 'Story arc scene detail'}
          </DialogDescription>
          <DialogTitle className='text-xl font-semibold normal-case leading-tight tracking-tight text-foreground'>
            {scene ? sceneDisplayLabel(scene) : 'Scene Analysis'}
          </DialogTitle>
          {scene?.title ? (
            <p className='text-xs uppercase tracking-[0.08em] text-muted-foreground'>{scene.heading}</p>
          ) : null}
          {analysis?.beatRole ? (
            <span className='mt-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary'>
              <Sparkles className='h-3 w-3' aria-hidden='true' />
              {DEFAULT_BEAT_LABELS[analysis.beatRole]}
            </span>
          ) : null}
        </DialogHeader>
        <div className='max-h-[68vh] space-y-7 overflow-y-auto px-6 py-6'>
          {sceneId ? (
            <>
              {analysis ? (
                <SceneAnalysisDetails analysis={analysis} lookup={lookup} />
              ) : (
                <p className='rounded-lg border border-border/50 bg-muted/20 px-4 py-3 text-sm text-muted-foreground'>
                  This scene was added after the analysis, so it has not been analysed yet.
                </p>
              )}
              {relatedAdditions.length > 0 ? (
                <SuggestedSceneAdditions additions={relatedAdditions} />
              ) : null}
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SceneAnalysisDetails({
  analysis,
  lookup,
}: {
  analysis: ScreenplaySceneAnalysis;
  lookup: StoryArcLookup;
}) {
  const { turn } = analysis;
  const { storyLine } = lookup.timeline;
  const raised = lookup.analysis.audienceQuestions.filter((question) => question.raisedInSceneId === analysis.sceneId);
  const answered = lookup.analysis.audienceQuestions.filter((question) => question.answeredInSceneId === analysis.sceneId);
  return (
    <>
      <Section title='Synopsis'>
        <p className='text-sm leading-7 text-foreground/85'>{analysis.synopsis}</p>
      </Section>

      <Section title='What changes'>
        <p className='text-sm leading-7 text-foreground/85'>
          <b>
            {turn.before === turn.after
              ? `Nothing changes: ${turn.valueAtStake} stays ${VALUE_CHARGE_LABELS[turn.after]}.`
              : `${capitalize(turn.valueAtStake)} goes from ${VALUE_CHARGE_LABELS[turn.before]} to ${VALUE_CHARGE_LABELS[turn.after]}.`}
          </b>{' '}
          {turn.reason}
        </p>
      </Section>

      {analysis.conflict ? (
        <Section title='Conflict'>
          <p className='text-sm leading-7 text-foreground/85'>{analysis.conflict}</p>
        </Section>
      ) : null}

      <Section title='Story line after this scene'>
        <p className='text-sm leading-7 text-foreground/85'>
          <span className='mr-2 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary'>
            {STORY_LINE_LEVEL_LABELS[analysis.storyLineLevel]}
          </span>
          “{storyLine.levelNames[analysis.storyLineLevel]}”
        </p>
      </Section>

      <QuestionList title='Raises' questions={raised} />
      <QuestionList title='Answers' questions={answered} showAnswer />

      <Section title='Critique'>
        <p className='rounded-lg border border-border/50 bg-muted/20 px-4 py-3 text-sm leading-7 text-foreground/85'>
          {analysis.critique.summary}
        </p>
      </Section>

      <CritiqueList
        title='Strengths'
        items={analysis.critique.strengths ?? []}
        tone='positive'
      />
      <CritiqueList
        title='Concerns'
        items={analysis.critique.concerns ?? []}
        tone='warning'
      />
      <CritiqueList
        title='Suggestions'
        items={analysis.critique.suggestions}
        tone='idea'
      />

      {analysis.critique.evidence.length > 0 ? (
        <Section title='Evidence'>
          <div className='space-y-3'>
            {analysis.critique.evidence.map((evidence, index) => (
              <blockquote
                key={`evidence-${index}`}
                className='flex gap-2.5 border-l-2 border-border/60 pl-3 text-sm italic leading-6 text-muted-foreground'
              >
                <Quote className='mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60' aria-hidden='true' />
                <span>{evidence.text}</span>
              </blockquote>
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}

function QuestionList({
  title,
  questions,
  showAnswer = false,
}: {
  title: string;
  questions: AudienceQuestion[];
  showAnswer?: boolean;
}) {
  if (questions.length === 0) {
    return null;
  }
  return (
    <Section title={title}>
      <ul className='space-y-2'>
        {questions.map((question) => (
          <li key={question.key} className='text-sm leading-6 text-foreground/85'>
            {question.isMain ? <b>Main question: {question.question}</b> : question.question}
            {showAnswer && question.answer ? (
              <span className='block text-muted-foreground'>{question.answer}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const TONE_STYLES = {
  positive: {
    icon: CheckCircle2,
    iconColor: 'text-emerald-500 dark:text-emerald-400',
  },
  warning: {
    icon: TriangleAlert,
    iconColor: 'text-amber-500 dark:text-amber-400',
  },
  idea: {
    icon: Lightbulb,
    iconColor: 'text-primary',
  },
} as const;

function CritiqueList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: keyof typeof TONE_STYLES;
}) {
  if (items.length === 0) {
    return null;
  }
  const { icon: Icon, iconColor } = TONE_STYLES[tone];
  return (
    <Section title={title}>
      <ul className='space-y-2.5'>
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className='flex gap-2.5'>
            <Icon
              className={cn('mt-0.5 h-4 w-4 shrink-0', iconColor)}
              aria-hidden='true'
            />
            <span className='text-sm leading-6 text-foreground/85'>{item}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function SuggestedSceneAdditions({
  additions,
}: {
  additions: SuggestedScene[];
}) {
  return (
    <Section title='Suggested Scenes'>
      <div className='space-y-3'>
        {additions.map((addition) => (
          <div
            key={`${addition.title}-${addition.placement.beforeSceneId ?? addition.placement.afterSceneId}`}
            className='rounded-lg border border-primary/30 bg-primary/[0.07] px-4 py-3'
          >
            <p className='text-sm font-semibold text-foreground'>{addition.title}</p>
            <p className='mt-1.5 text-sm leading-6 text-muted-foreground'>
              {addition.synopsis}
            </p>
            <p className='mt-2 flex gap-2 text-sm leading-6 text-primary'>
              <Lightbulb className='mt-0.5 h-4 w-4 shrink-0' aria-hidden='true' />
              <span>{addition.rationale}</span>
            </p>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className='space-y-3'>
      <h4 className='text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground'>
        {title}
      </h4>
      {children}
    </section>
  );
}

function findRelatedSuggestedSceneAdditions(
  lookup: StoryArcLookup,
  sceneId: string
): SuggestedScene[] {
  return lookup.analysis.suggestedScenes.filter((addition) =>
    addition.placement.beforeSceneId === sceneId ||
    addition.placement.afterSceneId === sceneId
  );
}
