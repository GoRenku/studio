import type { JsonValue } from '../../../media/contracts.js';
import { writeAudio } from '../audio-output.js';
import { fetchElevenLabsVoiceSampleAudio } from '../voice-samples.js';
import { requireString } from './input-fields.js';
import type { ElevenLabsOperation } from './registry.js';

export const elevenLabsVoiceSampleOperation: ElevenLabsOperation = {
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['voiceId'],
    properties: {
      voiceId: { type: 'string', minLength: 1 },
      apiBaseUrl: { type: 'string', minLength: 1 },
    },
  },
  validate(input, target) {
    requireString(input.voiceId, 'voiceId', target.model);
    if (input.apiBaseUrl !== undefined) {
      requireString(input.apiBaseUrl, 'apiBaseUrl', target.model);
    }
  },
  nativeRequest: voiceSampleRequest,
  async execute(input, target, context) {
    const request = voiceSampleRequest(input);
    const sample = await fetchElevenLabsVoiceSampleAudio({
      voiceId: request.voiceId,
      credential: context.credential,
      ...(request.apiBaseUrl === undefined ? {} : { apiBaseUrl: request.apiBaseUrl }),
      ...(context.logger ? { logger: context.logger } : {}),
      signal: context.signal,
      fetch: context.fetch,
    });
    const artifact = await writeAudio(
      sample.audioBytes,
      sample.mimeType,
      'mp3',
      target.model,
      context,
    );
    return {
      provider: 'elevenlabs',
      model: target.model,
      artifacts: [artifact],
      receipt: {
        voiceId: sample.voiceId,
        sampleId: sample.sampleId,
        voiceName: sample.voiceName,
        sampleFileName: sample.sampleFileName,
        fetchedAt: sample.fetchedAt,
        apiBaseUrl: sample.apiBaseUrl,
        contentLength: sample.contentLength,
      },
    };
  },
};

function voiceSampleRequest(input: Record<string, JsonValue>): { voiceId: string; apiBaseUrl?: string } {
  return {
    voiceId: input.voiceId as string,
    ...(typeof input.apiBaseUrl === 'string' ? { apiBaseUrl: input.apiBaseUrl } : {}),
  };
}
