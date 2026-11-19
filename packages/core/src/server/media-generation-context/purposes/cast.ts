import { readCastMemberCastingChoices } from '../../casting/choices.js';
import { readCastMemberRecord } from '../../database/access/cast-members.js';
import { ProjectDataError } from '../../project-data-error.js';
import { readCastMemberResourceFromSession } from '../../resources/continuity-subjects.js';
import type { MediaGenerationPurposeBuilder } from '../purpose-registry.js';
import { createReferenceSuggestion, suggestLookbookMedia } from '../reference-suggestions.js';
import { projectCastMemberContext, scenesForSubject } from '../scene-context.js';
import { readMediaGenerationLookbooks } from '../visual-language-context.js';
import { projectGenerationVoice } from '../reference-assets.js';

export const buildCastPurposeContext: MediaGenerationPurposeBuilder = (input) => {
  if (input.target.kind !== 'castMember') {
    throw invalidTarget();
  }
  const record = readCastMemberRecord(input.session, input.target.id);
  if (!record) {
    throw new ProjectDataError('CORE_MEDIA_GENERATION_CONTEXT_TARGET_NOT_FOUND', `Media generation target Cast Member was not found: ${input.target.id}.`);
  }
  const context = projectCastMemberContext(input.session, record, input.assetFiles);
  const voices = readCastMemberResourceFromSession(input.session, record.id).voices;
  const kinds = input.purpose === 'cast.profile' ? ['production'] as const : [];
  const visualLanguage = readMediaGenerationLookbooks({ assetFiles: input.assetFiles, session: input.session, projectFolder: input.projectFolder, kinds: [...kinds] });
  // A profile is made from the casting choices: each Look's cast picture, then each costume's picked sheet.
  const choices = readCastMemberCastingChoices(input.session, record.id);
  const owned = new Set(context.assetFileIds);
  const castPictureIds = choices.castPictureAssetFileIds.filter((id) => owned.has(id));
  const pickedSheetIds = choices.pickedSheetAssetFileIds.filter((id) => owned.has(id));
  const subject = { kind: 'castMember' as const, id: record.id };
  const identity = createReferenceSuggestion({
    id: 'cast-identity',
    role: 'continuity',
    subject,
    assetFiles: castPictureIds.map((id) => input.assetFiles.get(id)),
    selectedAssetFileIds: castPictureIds,
    workflowSelectedAssetFileIds: castPictureIds.slice(0, 1),
    files: input.files,
    collection: input.assetFiles,
    warnings: input.warnings,
  });
  const continuity = createReferenceSuggestion({
    id: 'cast-continuity',
    role: 'continuity',
    subject,
    assetFiles: pickedSheetIds.map((id) => input.assetFiles.get(id)),
    selectedAssetFileIds: pickedSheetIds,
    files: input.files,
    collection: input.assetFiles,
    warnings: input.warnings,
  });
  return {
    targetContext: {
      kind: 'castMember',
      ...context,
      scenes: scenesForSubject(input.screenplay, { type: 'castMember', id: record.id }),
      voices: voices.map((voice) => projectGenerationVoice(voice, input.assetFiles)),
    },
    visualLanguage,
    suggestedReferences: input.purpose === 'cast.voice-sample'
      ? []
      : [...suggestLookbookMedia({ lookbooks: visualLanguage, role: 'appearance', files: input.files, collection: input.assetFiles, warnings: input.warnings }), identity, continuity],
    resourceKeys: [],
  };
};

function invalidTarget(): ProjectDataError {
  return new ProjectDataError('CORE_GENERATION_TARGET_INVALID', 'Cast media generation requires a Cast Member target.');
}
