import type { ImportFdxScreenplayReport } from '@gorenku/studio-core/server';
import { currentCommandFiles } from '../../runtime/command-files.js';
import type { ScreenplayCommandContext } from './index.js';
import {
  notifyScreenplayMutation,
  requiredScreenplayFlag,
  resolveScreenplayProjectName,
  writeScreenplayJson,
} from './index.js';

export async function runScreenplayFdxImportCommand(
  context: ScreenplayCommandContext,
): Promise<number> {
  const report = await context.service.importFdxScreenplay({
    projectName: await resolveScreenplayProjectName(context),
    homeDir: context.homeDir,
    ...currentCommandFiles().source(requiredScreenplayFlag(context.flags.file, '--file')),
  });
  if (report.resourceKeys.length > 0) {
    await notifyScreenplayMutation(context, report, 'screenplay import-fdx');
  }
  if (context.json) {
    writeScreenplayJson(context.io, report);
  } else {
    writeHumanReport(context, report);
  }
  return 0;
}

function writeHumanReport(
  context: ScreenplayCommandContext,
  report: ImportFdxScreenplayReport,
): void {
  if (report.status === 'unchanged') {
    context.io.stdout.log(`FDX source is unchanged: ${report.screenplayImport.sourceFilename}`);
    return;
  }
  const counts = report.counts;
  context.io.stdout.log(`${report.status === 'imported' ? 'Imported' : 'Refreshed'} ${report.screenplayImport.sourceFilename}`);
  context.io.stdout.log(`SHA-256: ${report.screenplayImport.sha256}`);
  context.io.stdout.log(`Scenes: ${counts.scenes}`);
  context.io.stdout.log(
    `Blocks: ${counts.blocks}; Dialogue turns: ${counts.dialogueTurns}; Scene numbers: ${counts.productionSceneNumbers}`,
  );
  context.io.stdout.log(
    `Candidates: ${report.candidates.characterCues.length} character cues; ${report.candidates.sceneHeadings.length} scene headings; ${report.candidates.taggedSubjects.length} tagged subjects`,
  );
}
