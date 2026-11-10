import { useEffect, useMemo, useRef, useState } from 'react';
import { Redo2, Undo2, Video } from 'lucide-react';
import type { LocationSetLayout } from '@gorenku/studio-core/client';
import * as THREE from 'three';
import { Button } from '@/ui/button';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/resizable';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { StagingInspector } from './inspector/staging-inspector';
import { StagingOutline } from './outline/staging-outline';
import { RecordDialog } from './recording/record-dialog';
import { useStagingRecording } from './recording/use-staging-recording';
import { StageWorld, type StagePick } from './scene/stage-world';
import { framesToSeconds, stageFigures } from './scene/staging-entities';
import { createStagingEvaluator } from './scene/staging-evaluation';
import { DEGREES, headingToward } from './scene/motion-math';
import { setCameraFields, setFigureMarkFields, setObjectMarkFields } from './staging-edits';
import { addFixedCamera } from './edits/camera-edits';
import { eyeHeightView, movedTo, panToward } from './edits/camera-aim';
import { lensForVerticalFieldOfView } from './scene/camera-view';
import { useStaging, type StagingState } from './use-staging';
import { stagePickOf, type StagingSelection } from './staging-selection';
import { StagingTimeline } from './timeline/staging-timeline';
import { useStagingTransport } from './timeline/use-staging-transport';
import { CameraMonitor } from './viewport/camera-monitor';
import { SetView, type SetViewHandle } from './viewport/set-view';
import type { OrbitView } from './viewport/orbit-control';

export function StagingTab({ projectName, shotPlanId, onShowPrevis }: { projectName: string; shotPlanId: string; onShowPrevis(): void }) {
  const staging = useStaging(projectName, shotPlanId);
  if (!staging.report) {
    return staging.error ? (
      <div role='alert' className='flex items-center gap-3 p-8 text-sm text-destructive'>
        {staging.error}
        <Button variant='outline' size='sm' onClick={staging.reload}>Retry</Button>
      </div>
    ) : <p className='p-8 text-sm text-muted-foreground'>Loading the staging…</p>;
  }
  if (!staging.live) {
    return <p className='p-8 text-sm text-muted-foreground'>This Previs plan has no staging yet.</p>;
  }
  return <StagingWorkspace staging={staging} live={staging.live} projectName={projectName} shotPlanId={shotPlanId} onShowPrevis={onShowPrevis} />;
}

function StagingWorkspace({ staging, live, projectName, shotPlanId, onShowPrevis }: {
  staging: StagingState;
  live: StudioResolvedStaging;
  projectName: string;
  shotPlanId: string;
  onShowPrevis(): void;
}) {
  const document = live.staging;
  const rate = document.frameRate;
  const audioUrls = useMemo(() => new Map(live.assetFiles.map((file) => [file.assetFileId, file.url])), [live.assetFiles]);
  const transport = useStagingTransport({ frameCount: document.frameCount, rate, dialogue: document.dialogue, audioUrls });
  const evaluator = useMemo(() => createStagingEvaluator(live), [live]);
  const frame = Math.min(transport.frame, document.frameCount - 1);
  const state = useMemo(() => evaluator.evaluate(frame), [evaluator, frame]);
  const figures = useMemo(() => stageFigures(live), [live]);
  const [selection, setSelection] = useState<StagingSelection | null>(() => figures[0] ? { kind: 'figure', key: figures[0].key } : null);
  const [setLocked, setSetLocked] = useState(true);
  const [recordOpen, setRecordOpen] = useState(false);
  const setView = useRef<SetViewHandle>(null);
  const orbitMemory = useRef<OrbitView | null>(null);
  const recording = useStagingRecording({ projectName, shotPlanId, flushPending: staging.flushPending });
  const structureKey = useMemo(() => stageStructureKey(live), [live]);
  // The camera window shows and plays the selected camera; with anything else selected it shows the edit.
  const monitorCamera = selection?.kind === 'camera' ? selection.key : state.cutCamera;
  const cameraLabel = document.cameras.find((camera) => camera.key === monitorCamera)?.label ?? '';

  useStagingShortcuts({ toggle: transport.toggle, step: transport.step, undo: staging.undo, redo: staging.redo });

  const onDrag = (pick: StagePick, floor: { x: number; z: number }) => {
    const x = Math.round(floor.x * 100) / 100;
    const z = Math.round(floor.z * 100) / 100;
    if (pick.kind === 'figure') {
      staging.edit(setFigureMarkFields(document, pick.key, frame, { position: [x, z] }), { record: false });
    } else if (pick.kind === 'object') {
      const y = state.objects.get(pick.key)!.position[1];
      staging.edit(setObjectMarkFields(document, pick.key, frame, { position: [x, y, z] }), { record: false });
    } else if (pick.kind === 'camera' && document.cameras.find((camera) => camera.key === pick.key)?.placement.kind === 'fixed') {
      staging.edit(setCameraFields(document, pick.key, frame, movedTo(state.cameras.get(pick.key)!, { x, z })), { record: false });
    }
  };

  const onTurn = (pick: StagePick, floor: { x: number; z: number }) => {
    if (pick.kind === 'figure') {
      const figure = state.figures.get(pick.key)!;
      const facing = Math.round(headingToward(figure.x, figure.z, floor.x, floor.z) / DEGREES);
      staging.edit(setFigureMarkFields(document, pick.key, frame, { facing }), { record: false });
    } else if (pick.kind === 'object') {
      const object = state.objects.get(pick.key)!;
      const yaw = Math.round(headingToward(object.position[0], object.position[2], floor.x, floor.z) / DEGREES);
      staging.edit(setObjectMarkFields(document, pick.key, frame, { yaw }), { record: false });
    } else if (pick.kind === 'camera' && document.cameras.find((camera) => camera.key === pick.key)?.placement.kind === 'fixed') {
      staging.edit(setCameraFields(document, pick.key, frame, panToward(state.cameras.get(pick.key)!, floor)), { record: false });
    }
  };

  const onSetPieceMoved = (key: string, delta: { x: number; z: number }) => {
    if (!live.location) return;
    const layout: LocationSetLayout = {
      objects: live.location.layout.objects.map((object) => object.key !== key ? object : {
        ...object,
        blocks: object.blocks.map((block) => ({
          ...block,
          position: [round(block.position[0] + delta.x), block.position[1], round(block.position[2] + delta.z)],
        })),
      }),
    };
    void staging.writeSetLayout(layout);
  };

  const newCameraFromView = () => {
    const eye = setView.current?.orbitEye();
    if (!eye) return;
    const lens = lensForVerticalFieldOfView(eye.fieldOfView, document.output.width / document.output.height);
    const added = addFixedCamera(document, { ...eyeHeightView(eye), lens });
    staging.edit(added.staging);
    setSelection({ kind: 'camera', key: added.cameraKey });
  };

  const context = { live, state, frame, edit: staging.edit, checkpoint: staging.checkpoint, seek: transport.seek, select: setSelection };
  const seconds = framesToSeconds(document.frameCount, rate);
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='flex items-center gap-2 border-b border-border px-4 py-2'>
        <h2 className='truncate text-sm font-semibold'>{staging.report?.title}</h2>
        <span className='text-xs text-muted-foreground' aria-live='polite'>
          {staging.saveState === 'saving' ? 'Saving…' : staging.saveState === 'saved' ? 'Saved' : staging.saveState === 'error' ? staging.saveMessage : null}
        </span>
        <div className='ml-auto flex items-center gap-1'>
          <Button variant='ghost' size='icon' className='size-8' aria-label='Undo' disabled={!staging.canUndo} onClick={staging.undo}><Undo2 className='size-4' /></Button>
          <Button variant='ghost' size='icon' className='size-8' aria-label='Redo' disabled={!staging.canRedo} onClick={staging.redo}><Redo2 className='size-4' /></Button>
          <span className='mx-2 rounded-md border border-border px-2 py-1 text-[11px] tabular-nums text-muted-foreground'>
            {seconds.toFixed(2)} s · {Math.round(rate.numerator / rate.denominator)} fps · {document.output.width}×{document.output.height}
          </span>
          <Button size='sm' className='gap-1.5' onClick={() => { recording.reset(); setRecordOpen(true); transport.pause(); }}>
            <Video className='size-4' />
            Record revision {staging.report?.nextRevisionNumber}
          </Button>
        </div>
      </header>
      {staging.notice ? (
        <div role='status' className='flex items-center gap-3 border-b border-primary/40 bg-primary/10 px-4 py-1.5 text-xs'>
          {staging.notice}
          <Button variant='ghost' size='sm' className='ml-auto h-6 text-xs' onClick={staging.dismissNotice}>Dismiss</Button>
        </div>
      ) : null}
      <ResizablePanelGroup direction='vertical' className='min-h-0 flex-1'>
        <ResizablePanel defaultSize={66} minSize={35}>
          <div className='grid h-full min-h-0 grid-cols-[220px_minmax(0,1fr)_340px]'>
            <div className='min-h-0 border-r border-border'>
              <StagingOutline live={live} state={state} selection={selection} setLocked={setLocked} onSelect={setSelection} onToggleSetLock={() => setSetLocked((locked) => !locked)} onNewCameraFromView={newCameraFromView} />
            </div>
            <StageArea key={structureKey} live={live}>
              {(world, bounds) => (
                <div className='grid h-full min-h-0 grid-cols-[minmax(0,1fr)_340px]'>
                  <SetView
                    viewHandle={setView}
                    orbitMemory={orbitMemory}
                    world={world}
                    state={state}
                    bounds={bounds}
                    figures={figures}
                    selection={stagePickOf(selection)}
                    setLocked={setLocked}
                    onSelect={setSelection}
                    onDragStart={staging.checkpoint}
                    onDrag={onDrag}
                    onTurn={onTurn}
                    onSetPieceMoved={onSetPieceMoved}
                  />
                  <aside className='flex min-h-0 flex-col gap-3 border-l border-border p-3'>
                    <CameraMonitor world={world} state={state} cameraKey={monitorCamera} cameraLabel={cameraLabel} showsEdit={selection?.kind !== 'camera'} aspect={document.output.width / document.output.height} />
                    <StagingInspector
                      context={context}
                      selection={selection}
                      setLocked={setLocked}
                      onToggleSetLock={() => setSetLocked((locked) => !locked)}
                      writeCastStandIn={staging.writeCastStandIn}
                    />
                  </aside>
                </div>
              )}
            </StageArea>
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel defaultSize={34} minSize={18}>
          <StagingTimeline
            live={live}
            state={state}
            transport={transport}
            selection={selection}
            onSelect={setSelection}
            edit={staging.edit}
            checkpoint={staging.checkpoint}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
      <RecordDialog
        open={recordOpen}
        live={live}
        revisionNumber={staging.report?.nextRevisionNumber ?? 1}
        status={recording.status}
        edit={staging.edit}
        onRecord={() => void recording.record()}
        onCancel={recording.cancel}
        onClose={() => setRecordOpen(false)}
        onShowPrevis={() => { setRecordOpen(false); onShowPrevis(); }}
      />
    </div>
  );
}

/**
 * Owns the three.js stage. It is rebuilt only when the set, stand-ins,
 * cameras or the list of things in the staging change, not when marks move.
 */
function StageArea({ live, children }: {
  live: StudioResolvedStaging;
  children(world: StageWorld, bounds: { center: THREE.Vector3; size: number }): React.ReactNode;
}) {
  const initial = useRef(live);
  const [world, setWorld] = useState<StageWorld | null>(null);
  const [bounds] = useState(() => stageBounds(live));
  const [imageError, setImageError] = useState<string | null>(null);
  useEffect(() => {
    const mountedWorld = new StageWorld(initial.current, { editor: true });
    setWorld(mountedWorld);
    let active = true;
    void mountedWorld.ready().catch((caught: unknown) => {
      if (active) setImageError(caught instanceof Error ? caught.message : 'An image card could not be loaded.');
    });
    return () => {
      active = false;
      mountedWorld.dispose();
    };
  }, []);
  return (
    <div className='relative col-span-2 min-h-0'>
      {world ? children(world, bounds) : null}
      {imageError ? <p role='alert' className='absolute bottom-2 left-3 rounded bg-background px-2 py-1 text-xs text-destructive'>{imageError}</p> : null}
    </div>
  );
}

function stageBounds(live: StudioResolvedStaging): { center: THREE.Vector3; size: number } {
  const box = new THREE.Box3();
  for (const object of live.location?.layout.objects ?? []) {
    for (const block of object.blocks) box.expandByPoint(new THREE.Vector3(...block.position));
  }
  for (const figure of stageFigures(live)) {
    for (const mark of figure.marks) if (mark.position) box.expandByPoint(new THREE.Vector3(mark.position[0], 0, mark.position[1]));
  }
  if (box.isEmpty()) return { center: new THREE.Vector3(), size: 10 };
  return { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()).length() };
}

/** Everything the three.js stage is built from, apart from marks and timing. */
function stageStructureKey(live: StudioResolvedStaging): string {
  const { staging } = live;
  return JSON.stringify({
    location: live.location,
    cast: live.castStandIns,
    props: live.propStandIns,
    files: live.assetFiles.map((file) => file.url),
    extras: staging.extras.map((extra) => [extra.key, extra.standIn]),
    dressing: staging.dressing.map((entry) => [entry.key, entry.blocks, entry.imageCard]),
    cameras: staging.cameras.map((camera) => camera.key),
    output: staging.output,
  });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Space plays, arrows step a frame, Cmd/Ctrl-Z undoes and Shift-Cmd/Ctrl-Z redoes, outside text fields. */
function useStagingShortcuts(actions: { toggle(): void; step(frames: number): void; undo(): void; redo(): void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"], [role="slider"]')) return;
      if (event.key === ' ') {
        event.preventDefault();
        actions.toggle();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        actions.step(event.key === 'ArrowLeft' ? -1 : 1);
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) actions.redo();
        else actions.undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);
}
