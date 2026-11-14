import { StructuredError } from '@gorenku/studio-diagnostics';

/**
 * The saves the saved view shows for this whole wake, fixed by the front door
 * when it starts the sandbox. The same pin goes to the front door's file view,
 * so the folder Renku sees and the Saver's starting point always agree.
 */
export interface SavedViewPin {
  /** Temporary files stored after this time are left out of the view. */
  pinnedAt: number;
  projects: PinnedProject[];
}

export interface PinnedProject {
  projectFolder: string;
  projectId: string;
  saveId: string;
  /** `account`: the person's own save. `sample-library`: the sample film, shown before it is placed in the account. */
  source: 'account' | 'sample-library';
}

export const SAVED_VIEW_PIN_ENV = 'RENKU_SAVED_VIEW';

export function readSavedViewPin(environment: Readonly<Record<string, string | undefined>> = process.env): SavedViewPin {
  const raw = environment[SAVED_VIEW_PIN_ENV];
  let pin: SavedViewPin | null = null;
  try {
    pin = raw ? (JSON.parse(raw) as SavedViewPin) : null;
  } catch {
    pin = null;
  }
  if (!pin || typeof pin.pinnedAt !== 'number' || !Array.isArray(pin.projects)) {
    throw new StructuredError({
      code: 'SANDBOX_SAVED_VIEW_MISSING',
      message: `The sandbox was started without a valid ${SAVED_VIEW_PIN_ENV} setting.`,
      suggestion: 'The front door passes it when it starts the container; reload the page to start it again.',
    });
  }
  return pin;
}
