import {
  isMediaPurpose,
  type MediaPurpose,
} from '@gorenku/studio-core/client';
import { StructuredError } from '@gorenku/studio-diagnostics';

export function parseGenerationPurpose(purpose: string): MediaPurpose {
  if (isMediaPurpose(purpose)) {
    return purpose;
  }
  throw new StructuredError({
    code: 'CLI024',
    message: `Unsupported media purpose: ${purpose}.`,
    suggestion: 'Use one of the current focused media attachment purposes.',
  });
}
