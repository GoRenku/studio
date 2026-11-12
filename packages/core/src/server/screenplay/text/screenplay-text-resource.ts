import type { ScreenplayTextReport } from '../../../client/screenplay/index.js';
import type { ReadScreenplayTextInput } from '../../project-data-service-contracts.js';
import { withProject } from '../../project-operation.js';
import { readCanonicalScreenplay } from '../projections/screenplay.js';
import { renderScreenplayText } from './screenplay-text.js';

export async function readScreenplayText(input: ReadScreenplayTextInput): Promise<ScreenplayTextReport> {
  return withProject(input, ({ session }) => ({
    text: renderScreenplayText({
      screenplay: readCanonicalScreenplay(session),
      scenes: input.scenes,
      character: input.character,
      outline: input.outline,
    }),
  }));
}
