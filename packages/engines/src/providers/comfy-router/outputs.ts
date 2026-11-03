import { readFile, unlink } from 'node:fs/promises';
import type {
  GeneratedMediaArtifact,
  JsonValue,
  ProviderExecutionContext,
} from '../../media/contracts.js';
import { downloadProviderOutput, saveProviderOutputBytes } from '../../shared/downloads.js';
import { EngineError } from '../../shared/errors.js';
import type { ComfyRouterModelMetadata } from './metadata.js';
import {
  decodeBase64,
  isMediaType,
  parseBase64DataUri,
  sniffMediaType,
} from './media-types.js';

/** Router returns each model's native result: a JSON document or the media bytes themselves. */
export type ComfyRouterResult =
  | { kind: 'json'; body: JsonValue }
  | { kind: 'bytes'; bytes: Uint8Array; mimeType: string };

type OutputCandidate =
  | { kind: 'url'; url: string }
  | { kind: 'inline'; bytes: Uint8Array; mimeType: string };

/** Base64 shorter than this cannot hold a media file worth keeping. */
const MIN_INLINE_BASE64_LENGTH = 128;

/**
 * Router results have no common envelope, so every HTTPS URL and inline media
 * value in the result is a candidate. Only media of the model's declared output
 * kind is kept; companions such as a last-frame still or a citation link are
 * discarded, and a candidate that cannot be downloaded is skipped as long as
 * some media of the declared kind is found.
 */
export async function saveComfyRouterOutputs(input: {
  metadata: ComfyRouterModelMetadata;
  requestId: string;
  result: ComfyRouterResult;
  context: ProviderExecutionContext;
}): Promise<GeneratedMediaArtifact[]> {
  const candidates: OutputCandidate[] = input.result.kind === 'bytes'
    ? [{ kind: 'inline', bytes: input.result.bytes, mimeType: bytesMediaType(input.result) }]
    : findOutputCandidates(input.result.body);
  const artifacts: GeneratedMediaArtifact[] = [];
  let firstFailure: unknown;
  for (const candidate of candidates) {
    try {
      const artifact = await saveCandidate(input, candidate, artifacts.length);
      if (artifact) {
        artifacts.push(artifact);
      }
    } catch (error) {
      if (error instanceof EngineError && error.code === 'ENGINE_CANCELLED') {
        await removeArtifacts(artifacts);
        throw error;
      }
      firstFailure ??= error;
    }
  }
  if (artifacts.length === 0) {
    throw new EngineError(
      'ENGINE_OUTPUT_INVALID',
      `Comfy Router returned no ${input.metadata.outputKind} output.`,
      {
        provider: 'comfy-router',
        model: input.metadata.modelId,
        requestId: input.requestId,
        cause: firstFailure,
      },
    );
  }
  return artifacts;
}

function findOutputCandidates(value: JsonValue): OutputCandidate[] {
  const candidates: OutputCandidate[] = [];
  const urls = new Set<string>();
  visitStrings(value, (text) => {
    if (isHttpsUrl(text)) {
      if (!urls.has(text)) {
        urls.add(text);
        candidates.push({ kind: 'url', url: text });
      }
      return;
    }
    const inline = text.startsWith('data:') ? parseBase64DataUri(text) : decodeInlineMedia(text);
    if (inline) {
      candidates.push({ kind: 'inline', ...inline });
    }
  });
  return candidates;
}

async function saveCandidate(
  input: {
    metadata: ComfyRouterModelMetadata;
    requestId: string;
    context: ProviderExecutionContext;
  },
  candidate: OutputCandidate,
  index: number,
): Promise<GeneratedMediaArtifact | undefined> {
  const owner = {
    provider: 'comfy-router',
    model: input.metadata.modelId,
    requestId: input.requestId,
    index,
    context: input.context,
  };
  if (candidate.kind === 'inline') {
    return isOutputKind(candidate.mimeType, input.metadata)
      ? saveProviderOutputBytes({ ...owner, bytes: candidate.bytes, mimeType: candidate.mimeType })
      : undefined;
  }
  const downloaded = await downloadProviderOutput({ ...owner, url: candidate.url });
  if (isOutputKind(downloaded.mimeType, input.metadata)) {
    return downloaded;
  }
  // A host that labels media as a generic binary still gets its file typed from its bytes.
  const bytes = isMediaType(downloaded.mimeType) ? undefined : await readFile(downloaded.path);
  await unlink(downloaded.path).catch(() => undefined);
  const mimeType = bytes ? sniffMediaType(bytes) : undefined;
  return bytes && mimeType && isOutputKind(mimeType, input.metadata)
    ? saveProviderOutputBytes({ ...owner, bytes, mimeType })
    : undefined;
}

function bytesMediaType(result: { bytes: Uint8Array; mimeType: string }): string {
  return isMediaType(result.mimeType) ? result.mimeType : sniffMediaType(result.bytes) ?? result.mimeType;
}

function decodeInlineMedia(text: string): { bytes: Uint8Array; mimeType: string } | undefined {
  if (text.length < MIN_INLINE_BASE64_LENGTH) {
    return undefined;
  }
  const bytes = decodeBase64(text);
  const mimeType = bytes ? sniffMediaType(bytes) : undefined;
  return bytes && mimeType ? { bytes, mimeType } : undefined;
}

function isOutputKind(mimeType: string, metadata: ComfyRouterModelMetadata): boolean {
  return mimeType.startsWith(`${metadata.outputKind}/`);
}

function visitStrings(value: JsonValue, onString: (text: string) => void): void {
  if (typeof value === 'string') {
    onString(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => visitStrings(entry, onString));
    return;
  }
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach((entry) => visitStrings(entry, onString));
  }
}

function isHttpsUrl(value: string): boolean {
  if (!value.startsWith('https://')) {
    return false;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

async function removeArtifacts(artifacts: GeneratedMediaArtifact[]): Promise<void> {
  await Promise.all(artifacts.map((artifact) => unlink(artifact.path).catch(() => undefined)));
}
