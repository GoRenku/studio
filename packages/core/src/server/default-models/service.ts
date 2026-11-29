import path from 'node:path';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import {
  findImageDetailFields,
  type DefaultModelListGenerationTypes,
  type DefaultModelListLinkReport,
  type DefaultModelListResource,
  type ImageDetailLevel,
} from '../../client/default-models.js';
import type { JsonValue } from '../../client/json.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { SKILL_FILE_REFERENCE_PREFIX } from '../skills/skill-file-reference.js';
import { readBoundedSkillFile, type BoundedSkillFile } from '../skills/skill-files.js';
import { DEFAULT_MODEL_LIST_MAX_BYTES, defaultModelListTooLarge, parseDefaultModelList } from './document.js';
import { readDefaultModelListSource, writeDefaultModelListSource } from './source.js';

/**
 * Records where the Skill's Default Model List is, after checking it parses.
 * Renku keeps no copy: every reader parses the linked file when it reads.
 * `file` is a path on this computer, recorded as an absolute path, or a
 * `skill:<skill>/<path>` reference to the file of the Skills that ship with
 * Renku, recorded as the reference.
 */
export async function linkDefaultModelList(
  input: RenkuConfigPathOptions & { file: string }
): Promise<DefaultModelListLinkReport> {
  const file = input.file.startsWith(SKILL_FILE_REFERENCE_PREFIX) ? input.file : path.resolve(input.file);
  const generationTypes = await readListFile(file);
  const changed = await writeDefaultModelListSource(file, input);
  return { file, changed, generationTypes };
}

/**
 * Links `file` as linkDefaultModelList does, when no Default Model List is
 * linked yet; a link that exists stays as it is, even one that no longer
 * reads. Null when one was linked already.
 */
export async function linkDefaultModelListIfUnlinked(
  input: RenkuConfigPathOptions & { file: string }
): Promise<DefaultModelListLinkReport | null> {
  return (await readDefaultModelListSource(input)) === null ? await linkDefaultModelList(input) : null;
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
  let list: BoundedSkillFile;
  try {
    list = await readBoundedSkillFile(file, DEFAULT_MODEL_LIST_MAX_BYTES);
  } catch (error) {
    // Refusals of a skill: reference or of a path on a computer say what to pass instead.
    if (isStructuredError(error)) {
      throw error;
    }
    throw unreadableList(file, error instanceof Error ? error.message : String(error));
  }
  if (list.kind === 'notAFile') {
    throw unreadableList(file, 'it is not a file');
  }
  if (list.kind === 'tooLarge') {
    throw defaultModelListTooLarge(file);
  }
  return parseDefaultModelList(list.text, file);
}

function unreadableList(file: string, reason: string): StructuredError {
  return new StructuredError({
    code: 'DEFAULT_MODELS003',
    message: `Cannot read the Default Model List at ${file}: ${reason}`,
    suggestion: 'Link the default-models.json file of the installed Renku media-producer skill: renku generation default-models link --file <path>.',
  });
}
