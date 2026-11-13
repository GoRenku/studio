import type { EngineLogger } from '../media/contracts.js';

export type LocationWorldImageExtension = 'jpg' | 'jpeg' | 'png' | 'webp';

export interface LocationWorldImage {
  fileName: string;
  extension: LocationWorldImageExtension;
  mimeType: string;
  bytes: Uint8Array;
}

export type LocationWorldSource =
  | { kind: 'panorama'; image: LocationWorldImage }
  | { kind: 'multiImage'; images: LocationWorldImage[] };

export interface LocationWorldRequest {
  displayName: string;
  prompt?: string;
  source: LocationWorldSource;
  credential: string;
  logger?: EngineLogger;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  requestTimeoutMs?: number;
  operationTimeoutMs?: number;
}

/** A generated 3D World, with the provider id and model that made it. */
export interface LocationWorldResult {
  provider: string;
  model: string;
  operationId: string;
  worldId: string;
  body: ReadableStream<Uint8Array>;
  contentLength: number | null;
  mediaKind: 'model';
  mimeType: 'application/octet-stream';
  extension: 'spz';
}

/** The provider that turns Location images into a 3D World. */
export interface LocationWorldProvider {
  readonly id: string;
  readonly label: string;
  generate(request: LocationWorldRequest): Promise<LocationWorldResult>;
}
