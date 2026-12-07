import type { AudienceQuestion, StoryArcTimelineQuestion } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { cn } from '@/lib/utils';
import { StoryArcLane } from './story-arc-lane';
import type { StoryArcLookup } from './story-arc-lookup';
import { estimatedTextWidth, percentToX, spanStyle } from './story-arc-scale';

const ROW_HEIGHT = 22;
const BAR_HEIGHT = 14;
const LABEL_GAP_PX = 8;

interface StoryArcQuestionBarsLaneProps {
  lookup: StoryArcLookup;
  plotWidth: number;
  focusedQuestion: string | null;
  onPickQuestion: (key: string) => void;
}

/** One band per question, from the Scene raising it to the Scene answering it. */
export function StoryArcQuestionBarsLane({ lookup, plotWidth, focusedQuestion, onPickQuestion }: StoryArcQuestionBarsLaneProps) {
  const rows = lookup.timeline.questions.flatMap((placed) => {
    const question = lookup.questionByKey.get(placed.key);
    return question ? [{ placed, question }] : [];
  });
  return (
    <StoryArcLane height={rows.length * ROW_HEIGHT + 6}>
      {rows.map(({ placed, question }, index) => (
        <QuestionBar
          key={placed.key}
          placed={placed}
          question={question}
          top={index * ROW_HEIGHT}
          plotWidth={plotWidth}
          focused={focusedQuestion === placed.key}
          onPick={() => onPickQuestion(placed.key)}
        />
      ))}
    </StoryArcLane>
  );
}

function QuestionBar({
  placed,
  question,
  top,
  plotWidth,
  focused,
  onPick,
}: {
  placed: StoryArcTimelineQuestion;
  question: AudienceQuestion;
  top: number;
  plotWidth: number;
  focused: boolean;
  onPick: () => void;
}) {
  const text = `${question.isMain ? 'Main question: ' : ''}${question.question}${placed.answered ? '' : ' (never answered)'}`;
  const textWidth = estimatedTextWidth(text, 10.5);
  const start = percentToX(placed.startPercent, plotWidth);
  const end = percentToX(placed.endPercent, plotWidth);
  const inside = end - start >= textWidth + 10;
  const after = end + LABEL_GAP_PX + (placed.answered ? 0 : 6);
  const labelLeft = inside ? start + 6 : after + textWidth <= plotWidth ? after : Math.max(start - LABEL_GAP_PX - textWidth, 0);
  return (
    <>
      <Button
        type='button'
        variant='ghost'
        data-question-key={placed.key}
        aria-label={text}
        aria-pressed={focused}
        onClick={onPick}
        className={cn(
          'absolute min-w-1 rounded-[3px] border p-0',
          placed.answered ? 'border-primary bg-primary/20 hover:bg-primary/35' : 'border-(--story-arc-worse) bg-(--story-arc-worse)/20 hover:bg-(--story-arc-worse)/35',
          question.isMain && 'border-[1.5px]',
          question.isMain && (placed.answered ? 'bg-primary/35' : 'bg-(--story-arc-worse)/35'),
          focused && 'ring-2 ring-primary',
        )}
        style={{ ...spanStyle(placed.startPercent, placed.endPercent), top: top + (ROW_HEIGHT - BAR_HEIGHT) / 2, height: BAR_HEIGHT }}
      />
      {placed.answered ? null : (
        <span
          aria-hidden='true'
          className='pointer-events-none absolute h-0 w-0 border-y-[8px] border-l-[7px] border-y-transparent border-l-(--story-arc-worse)'
          style={{ left: end, top: top + (ROW_HEIGHT - BAR_HEIGHT) / 2 - 1 }}
        />
      )}
      <span
        className={cn(
          'pointer-events-none absolute whitespace-nowrap text-[10.5px] leading-[22px]',
          question.isMain ? 'font-bold' : 'font-medium',
          placed.answered ? 'text-foreground' : 'text-(--story-arc-worse)',
        )}
        style={{ left: labelLeft, top }}
      >
        {text}
      </span>
    </>
  );
}
