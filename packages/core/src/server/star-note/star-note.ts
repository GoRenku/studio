import { StructuredError } from '@gorenku/studio-diagnostics';
import type { StarNoteOffer } from '../../client/index.js';
import type { AccountStateStore } from '../account-state/account-state-store.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { validateProjectName } from '../commands/project-name-validation.js';
import { SAMPLE_FILM_PROJECT_NAME } from '../sample-film/sample-film-release.js';
import { hasGenerationActivity } from './generation-activity.js';

const STAR_NOTE_DOCUMENT = 'starNote' as const;

interface StarNoteState {
  version: 1;
  shownAt: string;
}

/**
 * Shows the star note once per user, for the first of the user's own
 * projects with generation activity. Records it before answering.
 */
export async function offerStarNote(
  input: RenkuConfigPathOptions & { projectName: string }
): Promise<StarNoteOffer> {
  if (input.projectName === SAMPLE_FILM_PROJECT_NAME) {
    return { show: false };
  }
  validateProjectName(input.projectName);
  const account = currentCoreHost().account(input);
  if (await readStarNoteState(account)) {
    return { show: false };
  }
  if (!(await projectHasGenerationActivity(input))) {
    return { show: false };
  }
  await writeStarNoteState(account, { version: 1, shownAt: new Date().toISOString() });
  return { show: true };
}

async function projectHasGenerationActivity(
  input: RenkuConfigPathOptions & { projectName: string }
): Promise<boolean> {
  const { session } = await currentCoreHost().projects.openProject({ ...input, lifetime: 'operation' });
  try {
    return hasGenerationActivity(session);
  } finally {
    session.close();
  }
}

async function readStarNoteState(account: AccountStateStore): Promise<StarNoteState | null> {
  const statePath = account.documentLocation(STAR_NOTE_DOCUMENT);
  let contents: string | null;
  try {
    contents = await account.readDocument(STAR_NOTE_DOCUMENT);
  } catch (error) {
    throw starNoteStateInvalidError(statePath, error instanceof Error ? error.message : String(error));
  }
  if (contents === null) {
    return null;
  }
  let state: unknown;
  try {
    state = JSON.parse(contents);
  } catch {
    throw starNoteStateInvalidError(statePath, 'It is not valid JSON.');
  }
  if (!isStarNoteState(state)) {
    throw starNoteStateInvalidError(statePath, 'It does not match the expected shape.');
  }
  return state;
}

function isStarNoteState(value: unknown): value is StarNoteState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const state = value as Record<string, unknown>;
  return state.version === 1 && typeof state.shownAt === 'string' &&
    !Number.isNaN(Date.parse(state.shownAt));
}

async function writeStarNoteState(account: AccountStateStore, state: StarNoteState): Promise<void> {
  try {
    await account.writeDocument(STAR_NOTE_DOCUMENT, `${JSON.stringify(state, null, 2)}\n`);
  } catch (error) {
    throw new StructuredError({
      code: 'STAR_NOTE_STATE_WRITE_FAILED',
      message: `Cannot write ${account.documentLocation(STAR_NOTE_DOCUMENT)}: ${error instanceof Error ? error.message : String(error)}`,
      suggestion: 'Check that the Renku state directory is writable.',
    });
  }
}

function starNoteStateInvalidError(statePath: string, reason: string): StructuredError {
  return new StructuredError({
    code: 'STAR_NOTE_STATE_INVALID',
    message: `Cannot read ${statePath}. ${reason}`,
    suggestion: 'Delete that file to reset it; the note may then show once more.',
  });
}
