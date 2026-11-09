import { useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { applyCameraPose } from '../scene/camera-view';
import type { StageWorld } from '../scene/stage-world';
import type { StagingFrameState } from '../scene/staging-evaluation';

/** Background of the camera window and of recordings. */
export const CAMERA_BACKGROUND = 0x4a545b;

export interface CameraMonitorProps {
  world: StageWorld;
  state: StagingFrameState;
  cameraKey: string;
  cameraLabel: string;
  /** The window shows the edit, following the cuts, rather than one chosen camera. */
  showsEdit: boolean;
  aspect: number;
}

/** What the chosen camera sees at the playhead, framed like the recording. */
export function CameraMonitor(props: CameraMonitorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<{ renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera } | null>(null);
  const latest = useRef(props);

  const draw = () => {
    const current = engine.current;
    const canvas = canvasRef.current;
    if (!current || !canvas || canvas.clientWidth === 0) return;
    const { world, state, cameraKey, aspect } = latest.current;
    const pose = state.cameras.get(cameraKey);
    if (!pose) return;
    current.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    world.apply(state);
    applyCameraPose(current.camera, pose, aspect);
    current.renderer.render(world.scene, current.camera);
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(CAMERA_BACKGROUND);
    engine.current = { renderer, camera: new THREE.PerspectiveCamera(30, 16 / 9, 0.03, 400) };
    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    const unsubscribe = latest.current.world.onRedraw(() => draw());
    return () => {
      unsubscribe();
      observer.disconnect();
      renderer.dispose();
      engine.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    latest.current = props;
    draw();
  });

  const pose = props.state.cameras.get(props.cameraKey);
  const onAir = props.state.cutCamera === props.cameraKey;
  return (
    <figure className='relative w-full overflow-hidden rounded-md border border-border bg-black' style={{ aspectRatio: String(props.aspect) }}>
      <canvas ref={canvasRef} className='block size-full' aria-label='Camera window' />
      <figcaption className='pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-2 py-1.5 text-[11px] font-medium text-white'>
        {props.showsEdit ? <span className='rounded bg-primary px-1.5 py-0.5 text-primary-foreground'>Edit</span> : null}
        <span className='rounded bg-black/55 px-1.5 py-0.5'>{props.cameraLabel}</span>
        {pose ? <span className='rounded bg-black/55 px-1.5 py-0.5 tabular-nums'>{Math.round(pose.lens)} mm</span> : null}
        {onAir ? <span className='ml-auto rounded bg-red-600 px-1.5 py-0.5 tracking-wide'>ON AIR</span> : null}
      </figcaption>
    </figure>
  );
}
