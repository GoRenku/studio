import type { ProviderAvailability } from '../../client/provider-availability.js';

/**
 * Answers which providers this runtime knows and whether each can generate
 * here. Each edition's composition root builds one; route choice, panels and
 * Studio read it instead of reading saved keys themselves.
 */
export interface ProviderAvailabilityReader {
  read(): Promise<ProviderAvailability[]>;
}
