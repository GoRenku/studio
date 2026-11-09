import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import { EDITOR_LAYER, type StagePick, type StageWorld } from '../scene/stage-world';
import type { StageFigure } from '../scene/staging-entities';
import type { StagingFrameState } from '../scene/staging-evaluation';
import {
  dragOrbit,
  dragTop,
  initialOrbitView,
  initialTopView,
  placeOrbitCamera,
  placeTopCamera,
  zoomOrbit,
  zoomTop,
  type OrbitView,
  type TopView,
} from './orbit-control';

const BACKGROUND = 0x2f3437;
const DRAG_THRESHOLD_PX = 3;

export interface SetViewProps {
  world: StageWorld;
  state: StagingFrameState;
  bounds: { center: THREE.Vector3; size: number };
  figures: StageFigure[];
  selection: StagePick | null;
  setLocked: boolean;
  onSelect(pick: StagePick | null): void;
  onDragStart(pick: StagePick): void;
  /** A figure, object or camera dragged to a floor point, relative to where the drag began. */
  onDrag(pick: StagePick, floor: { x: number; z: number }): void;
  /** Option-drag: turn a figure, object or fixed camera toward the floor point under the pointer, left or right only. */
  onTurn(pick: StagePick, floor: { x: number; z: number }): void;
  onSetPieceMoved(key: string, delta: { x: number; z: number }): void;
  /** Lets the tab read the 3D view's eye, for "New camera from this view". */
  viewHandle?: React.Ref<SetViewHandle>;
  /** Keeps the orbit view when the stage is rebuilt, such as after adding a camera. */
  orbitMemory?: React.MutableRefObject<OrbitView | null>;
}

export interface SetViewHandle {
  /** Where the orbit view's eye is, where it looks, and its vertical field of view in degrees. */
  orbitEye(): { position: [number, number, number]; aim: [number, number, number]; fieldOfView: number } | null;
}

interface PointerGesture {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  pan: boolean;
  /** Option-drag turns instead of moving. */
  turn: boolean;
  moved: boolean;
  pick: StagePick | null;
  /** Floor point under the pointer and the dragged thing's floor position when the drag began. */
  grab: { floor: THREE.Vector3; origin: { x: number; z: number } } | null;
}

/** The 3D set: orbit or top view, picking, and dragging at the playhead. */
export function SetView(props: SetViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'orbit' | 'top'>('orbit');
  const engine = useRef<{
    renderer: THREE.WebGLRenderer;
    orbitCamera: THREE.PerspectiveCamera;
    topCamera: THREE.OrthographicCamera;
    orbit: OrbitView;
    top: TopView;
  } | null>(null);
  const latest = useRef(props);
  const modeRef = useRef(mode);
  const gesture = useRef<PointerGesture | null>(null);
  const drawnFigures = useRef<StageFigure[] | null>(null);
  const setPieceOffset = useRef<{ key: string; delta: THREE.Vector3 } | null>(null);

  const draw = () => {
    const current = engine.current;
    const canvas = canvasRef.current;
    if (!current || !canvas) return;
    const { world, state, selection, figures } = latest.current;
    if (drawnFigures.current !== figures) {
      world.setFigurePaths(figures);
      drawnFigures.current = figures;
    }
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    current.renderer.setSize(width, height, false);
    world.apply(state, {
      selectedKey: selection?.kind === 'figure' || selection?.kind === 'object' ? selection.key : null,
      selectedCamera: selection?.kind === 'camera' ? selection.key : null,
    });
    const offset = setPieceOffset.current;
    for (const [key, group] of world.setPieces) {
      group.position.copy(offset?.key === key ? offset.delta : new THREE.Vector3());
    }
    const aspect = width / height;
    let camera: THREE.Camera;
    if (modeRef.current === 'top') {
      placeTopCamera(current.topCamera, current.top, aspect);
      camera = current.topCamera;
    } else {
      placeOrbitCamera(current.orbitCamera, current.orbit, aspect);
      camera = current.orbitCamera;
    }
    current.renderer.render(world.scene, camera);
    placeLabels(labelsRef.current, figures, state, camera, width, height);
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(BACKGROUND);
    const orbitCamera = new THREE.PerspectiveCamera(42, 1.6, 0.05, 400);
    orbitCamera.layers.enable(EDITOR_LAYER);
    const topCamera = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 400);
    topCamera.layers.enable(EDITOR_LAYER);
    const { center, size } = latest.current.bounds;
    const orbit = latest.current.orbitMemory?.current ?? initialOrbitView(center, size);
    engine.current = { renderer, orbitCamera, topCamera, orbit, top: initialTopView(center, size) };
    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    const unsubscribe = latest.current.world.onRedraw(() => draw());
    return () => {
      if (latest.current.orbitMemory && engine.current) latest.current.orbitMemory.current = engine.current.orbit;
      unsubscribe();
      observer.disconnect();
      renderer.dispose();
      engine.current = null;
    };
  }, []);

  // Every render redraws with the newest props; event handlers read the same refs.
  useLayoutEffect(() => {
    latest.current = props;
    modeRef.current = mode;
    draw();
  });

  useImperativeHandle(props.viewHandle, () => ({
    orbitEye: () => {
      const current = engine.current;
      if (!current) return null;
      const { target } = current.orbit;
      const { position, fov } = current.orbitCamera;
      return { position: [position.x, position.y, position.z], aim: [target.x, target.y, target.z], fieldOfView: fov };
    },
  }), []);

  const activeCamera = () => modeRef.current === 'top' ? engine.current!.topCamera : engine.current!.orbitCamera;

  const raycast = (event: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.layers.enableAll();
    raycaster.setFromCamera(pointer, activeCamera());
    return raycaster;
  };

  const floorPoint = (event: React.PointerEvent): THREE.Vector3 | null => {
    const point = new THREE.Vector3();
    return raycast(event).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), point) ? point : null;
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (!engine.current) return;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    const { world, state, setLocked } = latest.current;
    const pan = event.button === 2 || event.shiftKey;
    const hit = raycast(event).intersectObjects(world.pickables, false)[0];
    const pick = pan ? null : world.pickOf(hit?.object ?? null);
    const floor = floorPoint(event);
    const origin = pick ? floorPosition(pick, state) : null;
    const movable = pick && (pick.kind !== 'setPiece' || !setLocked);
    gesture.current = {
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      pan,
      turn: event.altKey && pick !== null && pick.kind !== 'setPiece',
      moved: false,
      pick,
      grab: movable && floor && origin ? { floor, origin } : null,
    };
    if (pick) latest.current.onSelect(pick);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const current = gesture.current;
    const view = engine.current;
    if (!current || !view) return;
    const deltaX = event.clientX - current.lastX;
    const deltaY = event.clientY - current.lastY;
    current.lastX = event.clientX;
    current.lastY = event.clientY;
    if (!current.moved && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD_PX) return;
    const firstMove = !current.moved;
    current.moved = true;
    if (current.pick && current.turn) {
      const floor = floorPoint(event);
      if (!floor) return;
      if (firstMove) latest.current.onDragStart(current.pick);
      latest.current.onTurn(current.pick, { x: floor.x, z: floor.z });
      return;
    }
    if (current.pick && current.grab) {
      const floor = floorPoint(event);
      if (!floor) return;
      const x = current.grab.origin.x + floor.x - current.grab.floor.x;
      const z = current.grab.origin.z + floor.z - current.grab.floor.z;
      if (current.pick.kind === 'setPiece') {
        setPieceOffset.current = { key: current.pick.key, delta: new THREE.Vector3(x - current.grab.origin.x, 0, z - current.grab.origin.z) };
        draw();
        return;
      }
      if (firstMove) latest.current.onDragStart(current.pick);
      latest.current.onDrag(current.pick, { x, z });
      return;
    }
    const canvas = canvasRef.current!;
    if (modeRef.current === 'top') view.top = dragTop(view.top, deltaX, deltaY, canvas.clientHeight);
    else view.orbit = dragOrbit(view.orbit, deltaX, deltaY, current.pan);
    draw();
  };

  const onPointerUp = () => {
    const current = gesture.current;
    gesture.current = null;
    if (!current) return;
    const offset = setPieceOffset.current;
    if (offset && current.pick?.kind === 'setPiece') {
      setPieceOffset.current = null;
      latest.current.onSetPieceMoved(offset.key, { x: offset.delta.x, z: offset.delta.z });
      return;
    }
    if (!current.moved && !current.pick && !current.pan) latest.current.onSelect(null);
  };

  const onWheel = (event: React.WheelEvent) => {
    const view = engine.current;
    if (!view) return;
    if (modeRef.current === 'top') view.top = zoomTop(view.top, event.deltaY);
    else view.orbit = zoomOrbit(view.orbit, event.deltaY);
    draw();
  };

  return (
    <div className='relative h-full min-h-0 w-full overflow-hidden bg-[#2f3437]'>
      <canvas
        ref={canvasRef}
        className='block size-full touch-none'
        aria-label='Set view'
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onContextMenu={(event) => event.preventDefault()}
      />
      <div ref={labelsRef} className='pointer-events-none absolute inset-0'>
        {props.figures.map((figure) => (
          <span
            key={figure.key}
            data-figure={figure.key}
            className='absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white'
          >
            {figure.label}
          </span>
        ))}
      </div>
      <ToggleGroup type='single' value={mode} onValueChange={(value) => value && setMode(value as 'orbit' | 'top')} className='absolute left-3 top-3 bg-background/90'>
        <ToggleGroupItem value='orbit'>Orbit</ToggleGroupItem>
        <ToggleGroupItem value='top'>Top</ToggleGroupItem>
      </ToggleGroup>
      <p className='pointer-events-none absolute bottom-2 left-3 text-[11px] text-white/60'>
        Drag to move · Option-drag to turn · drag empty space to orbit · Shift-drag to pan · scroll to zoom
      </p>
    </div>
  );
}

function floorPosition(pick: StagePick, state: StagingFrameState): { x: number; z: number } | null {
  if (pick.kind === 'figure') {
    const figure = state.figures.get(pick.key);
    return figure ? { x: figure.x, z: figure.z } : null;
  }
  if (pick.kind === 'object') {
    const object = state.objects.get(pick.key);
    return object ? { x: object.position[0], z: object.position[2] } : null;
  }
  if (pick.kind === 'camera') {
    const camera = state.cameras.get(pick.key);
    return camera ? { x: camera.position[0], z: camera.position[2] } : null;
  }
  return { x: 0, z: 0 };
}

function placeLabels(container: HTMLDivElement | null, figures: StageFigure[], state: StagingFrameState, camera: THREE.Camera, width: number, height: number) {
  if (!container) return;
  const point = new THREE.Vector3();
  for (const figure of figures) {
    const label = container.querySelector<HTMLElement>(`[data-figure="${CSS.escape(figure.key)}"]`);
    const pose = state.figures.get(figure.key);
    if (!label || !pose) continue;
    point.set(pose.x, pose.eyeY + figure.standIn.height * 0.18, pose.z).project(camera);
    const visible = point.z < 1;
    label.style.display = visible ? 'block' : 'none';
    label.style.left = `${(point.x + 1) / 2 * width}px`;
    label.style.top = `${(1 - point.y) / 2 * height}px`;
  }
}
