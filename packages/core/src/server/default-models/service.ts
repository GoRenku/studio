import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  findImageDetailFields,
  type DefaultModelListGenerationTypes,
  type DefaultModelListLinkReport,
  type DefaultModelListResource,
  type ImageDetailLevel,
} from '../../client/default-models.js';
import type { JsonValue } from '../../client/json.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { resolveSkillFileReference } from '../skills/skill-file-reference.js';
import { readSkillFileText } from '../skills/skill-files.js';
import { parseDefaultModelList } from './document.js';
import { readDefaultModelListSource, writeDefaultModelListSource } from './source.js';

/**
 * Records where the Skill's Default Model List is, after checking it parses.
 * Renku keeps no copy: every reader parses the linked file when it reads.
 * `file` is a path, or a `skill:<skill>/<path>` reference to the bundled file.
 */
export async function linkDefaultModelList(
  input: RenkuConfigPathOptions & { file: string }
): Promise<DefaultModelListLinkReport> {
  const file = path.resolve(await resolveSkillFileReference(input.file));
  const generationTypes = await readListFile(file);
  const changed = await writeDefaultModelListSource(file, input);
  return { file, changed, generationTypes };
}

export async function readDefaultModelList(
  options: RenkuConfigPathOptions = {}
): Promise<DefaultModelListResource> {
  const file = await readDefaultModelListSource(options);
  return file === null
    ? { state: 'notLinked' }
    : { state: 'linked', file, generationTypes: await readListFile(file) };
}

/** The generation types of the linked Default Model List, for readers that cannot work before one is linked. */
export async function readLinkedDefaultModelList(options: RenkuConfigPathOptions = {}): Promise<DefaultModelListGenerationTypes> {
  const list = await readDefaultModelList(options);
  if (list.state === 'notLinked') {
    throw new StructuredError({
      code: 'DEFAULT_MODELS004',
      message: 'No Default Model List is linked yet.',
      suggestion: 'Run renku generation default-models link --file <media-producer>/references/default-models.json, then try again.',
    });
  }
  return list.generationTypes;
}

/** The native fields of one detail level for a provider route, from the linked Default Model List. */
export async function readImageDetailFields(
  input: RenkuConfigPathOptions & { provider: string; route: string; level: ImageDetailLevel }
): Promise<Record<string, JsonValue>> {
  const fields = findImageDetailFields(await readLinkedDefaultModelList(input), input, input.level);
  if (!fields) {
    throw new StructuredError({
      code: 'DEFAULT_MODELS005',
      message: `${input.route} on ${input.provider} is not an image route of the Default Model List, so it has no detail levels.`,
      suggestion: 'Use the provider and route of an image or image edit entry in the Default Model List.',
    });
  }
  return fields;
}

async function readListFile(file: string): Promise<DefaultModelListGenerationTypes> {
  let contents: string;
  try {
    contents = await readSkillFileText(file);
  } catch (error) {
    throw new StructuredError({
      code: 'DEFAULT_MODELS003',
      message: `Cannot read the Default Model List at ${file}: ${error instanceof Error ? error.message : String(error)}`,
      suggestion: 'Link the default-models.json file of the installed Renku media-producer skill: renku generation default-models link --file <path>.',
    });
  }
  return parseDefaultModelList(contents, file);
}
