import type { ScreenplayAnalysisContextReport } from '../../../client/screenplay-analysis/index.js';
import { withProject } from '../../project-operation.js';
import type { ScreenplayAnalysisProjectInput } from '../../project-data-service-contracts.js';
import { analysisResourceKeys } from '../story-arc-resource.js';
import { projectScreenplayAnalysisContext } from '../context.js';

export async function readScreenplayAnalysisContext(
  input: ScreenplayAnalysisProjectInput = {},
): Promise<ScreenplayAnalysisContextReport> {
  return withProject(input, ({ project, session }) => ({
    valid: true,
    warnings: [],
    resourceKeys: analysisResourceKeys(),
    ...projectScreenplayAnalysisContext({
      session,
      project,
    }),
  }));
}
