import * as THREE from 'three';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { applyCameraPose } from '../scene/camera-view';
import { StageWorld } from '../scene/stage-world';
import { createStagingEvaluator } from '../scene/staging-evaluation';
import { CAMERA_BACKGROUND } from '../viewport/camera-monitor';

/** Renders frames of one resolved staging through its cameras onto its own canvas. */
export interface StageCameraRenderer {
  readonly canvas: HTMLCanvasElement;
  /** Renders `frame` through `cameraKey`, or through the camera the cuts put on air when omitted. */
  render(frame: number, cameraKey?: string): void;
  /** Releases the stage and the WebGL context. */
  dispose(): void;
}

/**
 * Builds the stage of a resolved staging at a fixed pixel size, the way the
 * recorder films it, and resolves once its image cards have loaded.
 */
export async function createStageCameraRenderer(
  resolved: StudioResolvedStaging,
  size: { width: number; height: number },
): Promise<StageCameraRenderer> {
  const { width, height } = size;
  const aspect = width / height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  let world: StageWorld | null = null;
  const dispose = () => {
    world?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(CAMERA_BACKGROUND);
    world = new StageWorld(resolved, { editor: false });
    await world.ready();
  } catch (caught) {
    dispose();
    throw caught;
  }
  const stage = world;
  const evaluator = createStagingEvaluator(resolved);
  const camera = new THREE.PerspectiveCamera(30, aspect, 0.03, 400);
  return {
    canvas,
    render(frame, cameraKey) {
      const state = evaluator.evaluate(frame);
      stage.apply(state);
      applyCameraPose(camera, state.cameras.get(cameraKey ?? state.cutCamera)!, aspect);
      renderer.render(stage.scene, camera);
    },
    dispose,
  };
}
