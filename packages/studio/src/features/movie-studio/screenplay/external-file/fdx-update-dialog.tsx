import { useRef, useState } from 'react';
import { Button } from '@/ui/button';
import { Textarea } from '@/ui/textarea';
import { FileUploadArea } from '@/ui/file-upload-area';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import type { FdxUpdateReview, FdxUpdateStatus } from '@gorenku/studio-core/client';
import { readStudioEdition } from '@/services/studio-edition';
import type { useFdxUpdate } from './use-fdx-update';

type FdxUpdateController = ReturnType<typeof useFdxUpdate>;
type FdxExportStatus = Exclude<FdxUpdateStatus, { state: 'notApplicable' }>;

/** Locally the person exports into the project folder; in Renku Cloud they download and upload the file instead. */
const FDX_EXPORT_HANDOFF_COPY = {
  local: {
    description: 'Export your updated screenplay as FDX to this file, replacing the previous export. Renku will ask before updating.',
    missing: 'Waiting for an FDX export at this path.',
  },
  cloud: {
    description: 'Upload your updated screenplay as FDX. It replaces the previous export, and Renku will ask before updating.',
    missing: 'No FDX export yet. Upload the updated screenplay to review it.',
  },
} as const;

export function FdxUpdateDialog({ controller }: { controller: FdxUpdateController }) {
  const later = useRef<HTMLButtonElement>(null);
  const { status, review, stale, busy, error } = controller;
  if (!status || status.state === 'notApplicable') return null;
  const edition = readStudioEdition();
  const handoffCopy = FDX_EXPORT_HANDOFF_COPY[edition];
  return (
    <Dialog open={controller.open} onOpenChange={(open) => { if (!open && (!busy || !review)) controller.dismiss(); }}>
      <DialogContent className='flex max-h-[85vh] max-w-3xl flex-col overflow-hidden' onOpenAutoFocus={(event) => { event.preventDefault(); later.current?.focus(); }}>
        <DialogHeader>
          <DialogTitle>{review || status.state === 'pending' ? 'Update screenplay?' : 'External screenplay'}</DialogTitle>
          <DialogDescription>{handoffCopy.description}</DialogDescription>
        </DialogHeader>
        <div className='space-y-3'>
          {edition === 'cloud'
            ? <UploadedFdxExport controller={controller} status={status} />
            : <FolderFdxExport controller={controller} status={status} />}
          {status.state === 'missing' && <p className='text-sm text-muted-foreground'>{handoffCopy.missing}</p>}
          {status.state === 'settling' && <p className='text-sm text-muted-foreground'>The export is still settling. Renku will check again.</p>}
          {status.state === 'current' && <p className='text-sm text-muted-foreground'>This export is already accepted.</p>}
          {status.state === 'unavailable' && status.diagnostics.map((issue) => <p key={issue.code} className='text-sm text-destructive'>{issue.message}</p>)}
          {error && <p role='alert' className='text-sm text-destructive'>{error}</p>}
          {stale && <p role='alert' className='text-sm font-medium text-destructive'>The screenplay changed again. Review the latest export.</p>}
          {busy && <p role='status' className='text-sm text-muted-foreground'>{review ? 'Updating screenplay…' : 'Reviewing export…'}</p>}
          {review?.removedOrReplacedScenes.length ? <p className='rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm'>
            Existing work for {review.removedOrReplacedScenes.length} {review.removedOrReplacedScenes.length === 1 ? 'Scene' : 'Scenes'} will lose its current Scene connection. Even a small dialogue edit can replace an entire Scene. Beats, Shot Plans, Shots, and audio remain in history and are not attached to replacement Scenes.
          </p> : null}
          {review && <p className='text-sm'>{review.beforeSceneCount} → {review.afterSceneCount} Scenes · {review.retainedSceneCount} retained · {review.newScenes.length} new · {review.removedOrReplacedScenes.length} removed or replaced</p>}
        </div>
        {review && <ReviewImpact review={review} />}
        <DialogFooter>
          <Button ref={later} variant='outline' disabled={busy && !!review} onClick={controller.dismiss}>Later</Button>
          {(!review || stale) && status.state === 'pending'
            ? <Button key='review' type='button' disabled={busy} onClick={controller.reviewLatest}>Review latest export</Button>
            : <Button key={`apply:${review?.reviewFingerprint}`} type='button' disabled={!review || stale || busy || status.state !== 'pending'} onClick={controller.apply}>Update screenplay</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Local edition: the export file's path, and its folder opened in the file manager. */
function FolderFdxExport({ controller, status }: { controller: FdxUpdateController; status: FdxExportStatus }) {
  const [copyError, setCopyError] = useState<string | null>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(status.exportPath); setCopyError(null); }
    catch { setCopyError('Unable to copy. Select the path and copy it manually.'); }
  };
  return <>
    <Textarea aria-label='External screenplay export path' className='resize-none font-mono text-xs' rows={3} readOnly value={status.exportPath} />
    <div className='flex flex-wrap gap-2'>
      <Button variant='outline' onClick={() => void copy()}>Copy path</Button>
      <Button variant='outline' onClick={controller.openFolder}>{controller.folderActionLabel}</Button>
      <Button variant='outline' onClick={controller.check}>Check for changes</Button>
    </div>
    {copyError && <p role='alert' className='text-sm text-destructive'>{copyError}</p>}
  </>;
}

/** Cloud edition: the export downloads to the person's computer, and the edited file is uploaded in its place. */
function UploadedFdxExport({ controller, status }: { controller: FdxUpdateController; status: FdxExportStatus }) {
  const hasExport = status.state === 'current' || status.state === 'pending';
  return <>
    <FileUploadArea label='FDX export drop target' title='Upload updated FDX' accept='.fdx' onUpload={controller.upload}
      className='p-0' cardClassName='min-h-28 p-4'>
      {(uploadCard) => uploadCard}
    </FileUploadArea>
    <div className='flex flex-wrap gap-2'>
      {hasExport && <Button variant='outline' onClick={controller.download}>Download FDX</Button>}
      <Button variant='outline' onClick={controller.check}>Check for changes</Button>
    </div>
  </>;
}

function ReviewImpact({ review }: { review: FdxUpdateReview }) {
  return <div className='min-h-0 space-y-4 overflow-y-auto pr-2 text-sm'>
    {review.change === 'sourceOnly' && <p>Only the source file changed. Screenplay content and production links stay the same.</p>}
    {review.survivingSceneOrderChanged && <p>The order of retained Scenes will change. Their production links stay attached.</p>}
    {review.openingChanged && <p>The screenplay opening will change.</p>}
    {review.analysisNeedsRefresh && <p>The active Screenplay Analysis will need refreshing.</p>}
    {review.removedOrReplacedScenes.length > 0 && <section className='space-y-2'>
      <h3 className='font-semibold'>Removed or replaced in Renku</h3>
      {review.removedOrReplacedScenes.map((scene) => <div key={scene.sceneId} className='rounded-md border p-3'>
        <p className='font-medium'>{scene.productionNumber ? `${scene.productionNumber} · ` : ''}{scene.heading}</p>
        {scene.title && <p>{scene.title}</p>}
        <p className='text-muted-foreground'>{scene.activeSceneBeats ? 'Active Beats · ' : ''}{scene.sceneBeatsRevisionCount} Beat revisions · {scene.shotPlanCount} Shot Plans · {scene.shotCount} Shots · {scene.dialogueAudioTakeCount} audio Takes</p>
      </div>)}
    </section>}
    {review.newScenes.length > 0 && <section className='space-y-2'>
      <h3 className='font-semibold'>New in Renku</h3>
      {review.newScenes.map((scene) => <p key={scene.sceneId}>{scene.productionNumber ? `${scene.productionNumber} · ` : ''}{scene.heading}</p>)}
    </section>}
  </div>;
}
