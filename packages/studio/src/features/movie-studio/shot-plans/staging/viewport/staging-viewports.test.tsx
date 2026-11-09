// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fictionalResolved } from '../staging-fixtures';
import { StageWorld, type StagePick } from '../scene/stage-world';
import { createStagingEvaluator } from '../scene/staging-evaluation';
import { StagingTab } from '../staging-tab';
import { useStaging } from '../use-staging';
import { CameraMonitor } from './camera-monitor';
import { SetView, type SetViewProps } from './set-view';

const renderers = vi.hoisted(() => [] as Array<{ render: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }>);
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  return {
    ...actual,
    WebGLRenderer: class {
      shadowMap = {};
      render = vi.fn((scene: THREE.Scene, camera: THREE.Camera) => {
        scene.updateMatrixWorld();
        camera.updateMatrixWorld();
      });
      dispose = vi.fn();
      setPixelRatio = vi.fn();
      setSize = vi.fn();
      setClearColor = vi.fn();
      constructor() { renderers.push(this); }
    },
  };
});
vi.mock('../use-staging', () => ({ useStaging: vi.fn() }));
vi.mock('../outline/staging-outline', () => ({ StagingOutline: () => null }));
vi.mock('../inspector/staging-inspector', () => ({ StagingInspector: () => null }));
vi.mock('../timeline/staging-timeline', () => ({ StagingTimeline: () => null }));
vi.mock('../recording/record-dialog', () => ({ RecordDialog: () => null }));
vi.mock('../recording/use-staging-recording', () => ({ useStagingRecording: () => ({ status: { state: 'idle' }, reset: vi.fn(), record: vi.fn(), cancel: vi.fn() }) }));
vi.mock('@/ui/resizable', () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));

describe('staging viewports', () => {
  let world: StageWorld;

  beforeEach(() => {
    renderers.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 640, height: 480 } as DOMRect);
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: () => void) {}
      observe() { this.callback(); }
      disconnect() {}
    });
    vi.stubGlobal('PointerEvent', MouseEvent);
    vi.stubGlobal('CSS', { escape: (value: string) => value });
    HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  });

  afterEach(() => {
    cleanup();
    world?.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setProps(): SetViewProps {
    const resolved = fictionalResolved();
    return {
      world,
      state: createStagingEvaluator(resolved).evaluate(0),
      bounds: { center: new THREE.Vector3(), size: 10 },
      figures: [], selection: null, setLocked: false,
      onSelect: vi.fn(), onDragStart: vi.fn(), onDrag: vi.fn(), onTurn: vi.fn(), onSetPieceMoved: vi.fn(),
    };
  }

  function loadedStaging() {
    const live = fictionalResolved();
    vi.mocked(useStaging).mockReturnValue({
      live,
      report: { project: { id: 'project', projectName: 'Ferry' }, shotPlanId: 'plan', sceneId: 'scene', title: 'Crossing', staging: live, resolvedHash: 'hash', nextRevisionNumber: 1, resourceKeys: [] },
      error: null, notice: null, saveState: 'idle', saveMessage: null,
      canUndo: false, canRedo: false,
      edit: vi.fn(), checkpoint: vi.fn(), undo: vi.fn(), redo: vi.fn(), reload: vi.fn(), dismissNotice: vi.fn(),
      flushPending: vi.fn().mockResolvedValue(true), writeCastStandIn: vi.fn(), writeSetLayout: vi.fn(),
    });
  }

  const picks: StagePick[] = [
    { kind: 'figure', key: 'cast:cast_ferryman' },
    { kind: 'object', key: 'dressing:chart' },
    { kind: 'setPiece', key: 'bench' },
  ];

  it.each(picks)('pans over a $kind without editing it for Shift, right-button, and Shift-Option gestures', (pick) => {
    const resolved = fictionalResolved();
    resolved.staging.dressing = [];
    world = new StageWorld(resolved, { editor: true });
    world.setPieces.set('bench', new THREE.Group());
    vi.spyOn(world, 'pickOf').mockReturnValue(pick);
    const props = setProps();
    render(<SetView {...props} />);
    const canvas = screen.getByLabelText('Set view');
    const previousDraws = renderers[0]!.render.mock.calls.length;
    for (const modifiers of [{ shiftKey: true }, { button: 2 }, { shiftKey: true, altKey: true }]) {
      fireEvent.pointerDown(canvas, { clientX: 320, clientY: 240, ...modifiers });
      fireEvent.pointerMove(canvas, { clientX: 350, clientY: 260, ...modifiers });
      fireEvent.pointerUp(canvas, modifiers);
    }
    expect(renderers[0]!.render.mock.calls.length).toBeGreaterThan(previousDraws);
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.onDragStart).not.toHaveBeenCalled();
    expect(props.onDrag).not.toHaveBeenCalled();
    expect(props.onTurn).not.toHaveBeenCalled();
    expect(props.onSetPieceMoved).not.toHaveBeenCalled();
    expect(world.setPieces.get('bench')!.position.toArray()).toEqual([0, 0, 0]);
  });

  it('still moves a figure with an ordinary drag', () => {
    const resolved = fictionalResolved();
    resolved.staging.dressing = [];
    world = new StageWorld(resolved, { editor: true });
    vi.spyOn(world, 'pickOf').mockReturnValue(picks[0]!);
    const props = setProps();
    render(<SetView {...props} />);
    const canvas = screen.getByLabelText('Set view');
    fireEvent.pointerDown(canvas, { clientX: 320, clientY: 240 });
    fireEvent.pointerMove(canvas, { clientX: 350, clientY: 260 });
    fireEvent.pointerUp(canvas);
    expect(props.onDragStart).toHaveBeenCalledExactlyOnceWith(picks[0]);
    expect(props.onDrag).toHaveBeenCalledWith(picks[0], { x: expect.any(Number), z: expect.any(Number) });
  });

  it('redraws both paused viewports when a texture loads and unsubscribes on unmount', async () => {
    let finish!: (texture: THREE.Texture) => void;
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const resolved = fictionalResolved();
    world = new StageWorld(resolved, { editor: true });
    const props = setProps();
    const { unmount } = render(<>
      <SetView {...props} />
      <CameraMonitor world={world} state={props.state} cameraKey='wide' cameraLabel='Wide' showsEdit={false} aspect={16 / 9} />
    </>);
    const counts = renderers.map((renderer) => renderer.render.mock.calls.length);
    await act(async () => { finish(new THREE.Texture()); await world.ready(); });
    renderers.forEach((renderer, index) => expect(renderer.render).toHaveBeenCalledTimes(counts[index]! + 1));
    unmount();
    renderers.forEach((renderer) => expect(renderer.dispose).toHaveBeenCalledOnce());
  });

  it('loads image cards in the mounted world when Strict Mode replays effects', async () => {
    loadedStaging();
    const loads: Array<(texture: THREE.Texture) => void> = [];
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(() => new Promise((resolve) => { loads.push(resolve); }));
    const { unmount } = render(<React.StrictMode><StagingTab projectName='Ferry' shotPlanId='plan' onShowPrevis={vi.fn()} /></React.StrictMode>);
    expect(loads).toHaveLength(2);
    const textures = loads.map(() => new THREE.Texture());
    const disposals = textures.map((texture) => vi.spyOn(texture, 'dispose'));
    const counts = renderers.map((renderer) => renderer.render.mock.calls.length);
    await act(async () => { loads.forEach((finish, index) => finish(textures[index]!)); });
    expect(disposals[0]).toHaveBeenCalledOnce();
    expect(disposals[1]).not.toHaveBeenCalled();
    const active = renderers.filter((renderer) => renderer.dispose.mock.calls.length === 0);
    expect(active).toHaveLength(2);
    active.forEach((renderer) => expect(renderer.render.mock.calls.length).toBeGreaterThan(counts[renderers.indexOf(renderer)]!));
    unmount();
    expect(disposals[1]).toHaveBeenCalledOnce();
  });

  it('shows an image-loading failure in the staging workspace', async () => {
    loadedStaging();
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('Image unavailable'));
    render(<StagingTab projectName='Ferry' shotPlanId='plan' onShowPrevis={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('alert').textContent).toBe('An image card could not be loaded.');
  });
});
