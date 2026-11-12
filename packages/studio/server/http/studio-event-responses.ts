import type {
  StudioCurrent,
  StudioEventReadResult,
} from '@gorenku/studio-core/server';

export function toStudioEventReadResponse(result: StudioEventReadResult) {
  return {
    events: result.events,
    nextCursor: result.nextCursor,
    warnings: result.warnings,
    resetCursor: result.resetCursor,
  };
}

export function toStudioCurrentResponse(current: StudioCurrent): StudioCurrent {
  return current;
}
