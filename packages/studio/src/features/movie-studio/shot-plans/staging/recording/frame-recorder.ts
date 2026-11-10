import { BufferTarget, CanvasSource, canEncodeVideo, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny';
import { stagingCoverageSpans, stagingRecordingFrameCount, type StagingCoverageSpan } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { createStageCameraRenderer } from './stage-camera-renderer';

/** A recording failure with a code the recorder page reports to the agent. */
export class StagingRecordingError extends Error {
  readonly code: string;
  readonly suggestion: string;

  constructor(code: string, message: string, suggestion: string) {
    super(message);
    this.name = 'StagingRecordingError';
    this.code = code;
    this.suggestion = suggestion;
  }
}

/** The videos one recording makes: the cut and one video per coverage span. */
export interface RecordedStagingVideos {
  cutVideo: Uint8Array;
  coverageVideos: Array<StagingCoverageSpan & { video: Uint8Array }>;
}

/**
 * Renders a staging into silent H.264 MP4s at exact frame times: every frame
 * in order through the cut cameras, then each coverage span through its own
 * camera.
 */
export async function recordStagingVideos(input: {
  resolved: StudioResolvedStaging;
  onProgress?(frame: number, frameCount: number): void;
  signal?: AbortSignal;
}): Promise<RecordedStagingVideos> {
  const { staging } = input.resolved;
  const { width, height } = staging.output;
  const rate = staging.frameRate;
  if (!(await canEncodeVideo('avc', { width, height, bitrate: QUALITY_HIGH }))) {
    throw new StagingRecordingError(
      'STUDIO_STAGING_ENCODER_UNSUPPORTED',
      'This browser cannot write H.264 MP4 video.',
      'Record in Google Chrome or Microsoft Edge.',
    );
  }
  const stage = await createStageCameraRenderer(input.resolved, { width, height });
  try {
    const frameSeconds = rate.denominator / rate.numerator;
    const spans = stagingCoverageSpans(staging);
    const total = stagingRecordingFrameCount(staging);
    let rendered = 0;
    const film = async (startFrame: number, endFrame: number, cameraKey?: string) => {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const source = new CanvasSource(stage.canvas, { codec: 'avc', bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(source, { frameRate: rate.numerator / rate.denominator });
      await output.start();
      for (let frame = startFrame; frame < endFrame; frame += 1) {
        if (input.signal?.aborted) {
          await output.cancel();
          throw new DOMException('Recording cancelled.', 'AbortError');
        }
        stage.render(frame, cameraKey);
        await source.add((frame - startFrame) * frameSeconds, frameSeconds);
        rendered += 1;
        input.onProgress?.(rendered, total);
      }
      await output.finalize();
      return new Uint8Array(output.target.buffer!);
    };
    const cutVideo = await film(0, staging.frameCount);
    const coverageVideos: RecordedStagingVideos['coverageVideos'] = [];
    for (const span of spans) {
      coverageVideos.push({ ...span, video: await film(span.startFrame, span.endFrame, span.camera) });
    }
    return { cutVideo, coverageVideos };
  } finally {
    stage.dispose();
  }
}
