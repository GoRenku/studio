import { Textarea } from '@/ui/textarea';
import { setDescription } from '../staging-edits';
import type { InspectorContext } from './inspector-parts';

/** The Markdown description saved with every recorded revision. */
export function DescriptionEditor({ context }: { context: InspectorContext }) {
  const { live, edit, checkpoint } = context;
  return (
    <div className='flex h-full min-h-0 flex-col gap-2'>
      <p className='text-[11px] text-muted-foreground'>Saved with each recorded revision and shown in the Previs tab.</p>
      <Textarea
        value={live.staging.description}
        onFocus={checkpoint}
        onChange={(event) => edit(setDescription(live.staging, event.target.value), { record: false })}
        className='min-h-[240px] flex-1 resize-none font-mono text-xs leading-relaxed'
        aria-label='Description'
      />
    </div>
  );
}
