import type { RouteChoiceProviderReason } from '@gorenku/studio-core/client';

/** What Studio says beside a provider about why it can or cannot generate here; a saved key and Codex's built-in generation need nothing said. */
const PROVIDER_AVAILABILITY_NOTES: Record<RouteChoiceProviderReason, string | null> = {
  'key-saved': null,
  'built-in': null,
  'key-missing': 'API key missing',
  'through-ai-app': 'through your AI app',
  'not-in-cloud': 'not available in Renku Cloud',
};

export function providerAvailabilityNote(reason: RouteChoiceProviderReason): string | null {
  return PROVIDER_AVAILABILITY_NOTES[reason];
}

/** A provider's name with its availability note, such as "Acme (through your AI app)". */
export function providerLabelWithNote(label: string, reason: RouteChoiceProviderReason): string {
  const note = providerAvailabilityNote(reason);
  return note ? `${label} (${note})` : label;
}
