import * as THREE from 'three';
import { BufferTarget, CanvasSource, canEncodeVideo, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny';
import { stagingCoverageSpans, stagingRecordingFrameCount, type StagingCoverageSpan } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { applyCameraPose } from '../scene/camera-view';
import { StageWorld } from '../scene/stage-world';
import { createStagingEvaluator, type StagingFrameState } from '../scene/staging-evaluation';
import { CAMERA_BACKGROUND } from '../viewport/camera-monitor';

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
 * in order through the cut cameras, then each run with extra coverage through
 * its own camera.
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
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(CAMERA_BACKGROUND);
  const world = new StageWorld(input.resolved, { editor: false });
  try {
    await world.ready();
    const evaluator = createStagingEvaluator(input.resolved);
    const camera = new THREE.PerspectiveCamera(30, width / height, 0.03, 400);
    const frameSeconds = rate.denominator / rate.numerator;
    const spans = stagingCoverageSpans(staging);
    const total = stagingRecordingFrameCount(staging);
    let rendered = 0;
    const film = async (startFrame: number, endFrame: number, cameraKey: (state: StagingFrameState) => string) => {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const source = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(source, { frameRate: rate.numerator / rate.denominator });
      await output.start();
      for (let frame = startFrame; frame < endFrame; frame += 1) {
        if (input.signal?.aborted) {
          await output.cancel();
          throw new DOMException('Recording cancelled.', 'AbortError');
        }
        const state = evaluator.evaluate(frame);
        world.apply(state);
        applyCameraPose(camera, state.cameras.get(cameraKey(state))!, width / height);
        renderer.render(world.scene, camera);
        await source.add((frame - startFrame) * frameSeconds, frameSeconds);
        rendered += 1;
        input.onProgress?.(rendered, total);
      }
      await output.finalize();
      return new Uint8Array(output.target.buffer!);
    };
    const cutVideo = await film(0, staging.frameCount, (state) => state.cutCamera);
    const coverageVideos: RecordedStagingVideos['coverageVideos'] = [];
    for (const span of spans) {
      coverageVideos.push({ ...span, video: await film(span.startFrame, span.endFrame, () => span.camera) });
    }
    return { cutVideo, coverageVideos };
  } finally {
    world.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
