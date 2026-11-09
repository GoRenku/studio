import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { StudioSelection } from '@gorenku/studio-core/client';
import type { DebouncedSaveStatus } from '@/hooks/use-debounced-autosave';
import { createInspirationFolder } from '@/services/studio-visual-language-api';
import {
  matchesVisualLanguageInspirationResource,
  useStudioResourceRefresh,
} from '@/hooks/use-studio-resource-refresh';
import type { ProjectShellWithHttp } from '@/services/studio-project-contracts';
import type { SaveNotificationStatus } from '@/ui/save-notification';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/ui/resizable';
import { CastOverviewPanel } from './cast/cast-overview-panel';
import { CastMemberPanel } from './cast/cast-member-panel';
import { LocationOverviewPanel } from './locations/location-overview-panel';
import { LocationPanel } from './locations/location-panel';
import { PropOverviewPanel } from './props/prop-overview-panel';
import { PropPanel } from './props/prop-panel';
import { MOVIE_STUDIO_LAYOUT } from './movie-studio-layout';
import { PanelShell } from './panel-shell';
import { ProjectDetailsPanel } from './project-details/project-details-panel';
import { ScreenplayBeatGallery } from './screenplay/screenplay-beat-gallery';
import { Button } from '@/ui/button';
import { useFdxUpdate } from './screenplay/external-file/use-fdx-update';
import { FdxUpdateDialog } from './screenplay/external-file/fdx-update-dialog';
import { ScenePanel } from './scenes/scene-panel';
import { StoryArcPanel } from './story-arc/story-arc-panel';
import { StudioSidebar } from './studio-sidebar/studio-sidebar';
import type { StudioUpdateController } from '@/app/use-studio-update';
import { TrashPanel } from './trash/trash-panel';
import {
  useMovieStudioNavigation,
} from './use-movie-studio-navigation';
import { sceneDisplayLabel } from './screenplay/scene-label';
import { useStudioSelectionResolution } from './use-movie-studio-selection-resolution';
import type { StudioSelectionHistory } from './movie-studio-selection';
import { InspirationFolderCreateDialog } from './visual-language/inspiration-folder-create-dialog';
import { VisualLanguagePanel } from './visual-language/visual-language-panel';
import {
  idleSaveNotification,
  saveNotificationStatusesEqual,
} from './detail-save-notification';

interface MovieStudioScreenProps {
  update: StudioUpdateController;
  project: ProjectShellWithHttp;
  onHome: () => void;
  onProjectChange: (project: ProjectShellWithHttp) => void;
  onNavigateSelection: (
    selection: StudioSelection,
    navigation?: { history?: StudioSelectionHistory }
  ) => Promise<{ routeChanged: boolean }>;
  selection: StudioSelection | null;
}

export function MovieStudioScreen({
  update,
  project,
  onHome,
  onProjectChange,
  onNavigateSelection,
  selection: routeSelection,
}: MovieStudioScreenProps) {
  const fdxUpdate = useFdxUpdate(project.project.projectName, project.project.id);
  const screenplayNavigation = useMovieStudioNavigation(
    project,
    routeSelection ?? { type: 'projectInformation' }
  );
  const studioSelection = useStudioSelectionResolution(
    project,
    routeSelection,
    screenplayNavigation
  );
  const { selection, resolvedSelection } = studioSelection;
  useEffect(() => {
    if (selection.type === 'scene' && !resolvedSelection.valid) {
      void onNavigateSelection({ type: 'screenplay' });
    }
  }, [selection, resolvedSelection.valid, onNavigateSelection]);
  const [projectInformationAutosave, setProjectInformationAutosave] =
    useState<DebouncedSaveStatus>({
      state: 'idle',
      message: null,
      flushPending: async () => true,
    });
  const [inspirationFoldersRevision, setInspirationFoldersRevision] = useState(0);
  const [sceneHeaderAction, setSceneHeaderAction] = useState<{
    sceneId: string;
    action: ReactNode | null;
  } | null>(null);
  const [sceneHeaderTitle, setSceneHeaderTitle] = useState<{
    sceneId: string;
    title: string | null;
  } | null>(null);
  const [sceneSaveNotification, setSceneSaveNotification] = useState<{
    sceneId: string;
    status: SaveNotificationStatus;
  } | null>(null);
  const handleProjectInformationSaveStatusChange = useCallback(
    (status: DebouncedSaveStatus) => {
      setProjectInformationAutosave(status);
    },
    []
  );
  const handleInspirationFoldersChange = useCallback(() => {
    setInspirationFoldersRevision((current) => current + 1);
  }, []);

  useStudioResourceRefresh({
    projectName: project.project.projectName,
    matches: (resourceKeys) =>
      matchesVisualLanguageInspirationResource(resourceKeys),
    onRefresh: handleInspirationFoldersChange,
  });
  const selectMovieStudioSurface = useCallback(
    (nextSelection: StudioSelection, history?: StudioSelectionHistory) => {
      void onNavigateSelection(nextSelection, { history });
    },
    [onNavigateSelection]
  );

  const sceneNeighbors = useMemo<{
    previousScene: { id: string; title: string } | null;
    nextScene: { id: string; title: string } | null;
  }>(() => {
    if (selection.type !== 'scene') {
      return { previousScene: null, nextScene: null };
    }
    const scenes = screenplayNavigation.orderedScenes;
    const sceneIndex = scenes.findIndex((scene) => scene.id === selection.id);
    if (sceneIndex === -1) {
      return { previousScene: null, nextScene: null };
    }
    const previousScene =
      sceneIndex > 0
        ? {
            id: scenes[sceneIndex - 1].id,
            title: sceneDisplayLabel(scenes[sceneIndex - 1]),
          }
        : null;
    const nextScene =
      sceneIndex < scenes.length - 1
        ? {
            id: scenes[sceneIndex + 1].id,
            title: sceneDisplayLabel(scenes[sceneIndex + 1]),
          }
        : null;

    return { previousScene, nextScene };
  }, [
    selection,
    screenplayNavigation.orderedScenes,
  ]);

  const activeSaveNotification =
    selection.type === 'projectInformation'
      ? projectInformationAutosave
      : selection.type === 'scene'
        ? sceneSaveNotification?.sceneId === selection.id
          ? sceneSaveNotification.status
          : idleSaveNotification
        : undefined;
  const activeSceneHeaderAction =
    selection.type === 'scene' && sceneHeaderAction?.sceneId === selection.id
      ? sceneHeaderAction.action
      : null;
  const activeHeaderTitle =
    selection.type === 'scene' &&
    sceneHeaderTitle?.sceneId === selection.id &&
    sceneHeaderTitle.title
      ? sceneHeaderTitle.title
      : resolvedSelection.kicker;
  const activeSceneId = selection.type === 'scene' ? selection.id : null;
  const handleSceneHeaderActionChange = useCallback(
    (sceneId: string, action: ReactNode | null) => {
      setSceneHeaderAction((current) => {
        if (
          current &&
          current.sceneId === sceneId &&
          current.action === action
        ) {
          return current;
        }
        return { sceneId, action };
      });
    },
    []
  );
  const handleSceneSaveNotificationChange = useCallback(
    (sceneId: string, status: SaveNotificationStatus) => {
      setSceneSaveNotification((current) => {
        if (
          current &&
          current.sceneId === sceneId &&
          saveNotificationStatusesEqual(current.status, status)
        ) {
          return current;
        }
        return { sceneId, status };
      });
    },
    []
  );
  const handleSceneHeaderTitleChange = useCallback(
    (sceneId: string, title: string | null) => {
      setSceneHeaderTitle((current) => {
        if (
          current &&
          current.sceneId === sceneId &&
          current.title === title
        ) {
          return current;
        }
        return { sceneId, title };
      });
    },
    []
  );
  const handleActiveSceneHeaderActionChange = useCallback(
    (action: ReactNode | null) => {
      if (!activeSceneId) {
        return;
      }
      handleSceneHeaderActionChange(activeSceneId, action);
    },
    [activeSceneId, handleSceneHeaderActionChange]
  );
  const handleActiveSceneSaveNotificationChange = useCallback(
    (status: SaveNotificationStatus) => {
      if (!activeSceneId) {
        return;
      }
      handleSceneSaveNotificationChange(activeSceneId, status);
    },
    [activeSceneId, handleSceneSaveNotificationChange]
  );
  const handleActiveSceneHeaderTitleChange = useCallback(
    (title: string | null) => {
      if (!activeSceneId) {
        return;
      }
      handleSceneHeaderTitleChange(activeSceneId, title);
    },
    [activeSceneId, handleSceneHeaderTitleChange]
  );

  const handleCreateInspirationFolder = useCallback(
    async (name: string) => {
      const folder = await createInspirationFolder(project.project.projectName, name);
      handleInspirationFoldersChange();
      await onNavigateSelection({ type: 'inspiration', folderId: folder.id });
    },
    [handleInspirationFoldersChange, onNavigateSelection, project.project.projectName]
  );

  return (
    <div className='h-screen w-screen bg-background text-foreground p-3 flex flex-col gap-3'>
      <FdxUpdateDialog controller={fdxUpdate} />
      <main className='flex-1 min-h-0'>
        <ResizablePanelGroup
          id='movie-studio-shell-layout'
          autoSaveId='renku-studio.movie-studio.shell'
          direction='horizontal'
          className='min-h-0'
        >
          <ResizablePanel
            id='movie-studio-sidebar'
            defaultSize={MOVIE_STUDIO_LAYOUT.sidebarDefaultSizePercent}
            minSize={MOVIE_STUDIO_LAYOUT.sidebarMinSizePercent}
            maxSize={MOVIE_STUDIO_LAYOUT.sidebarMaxSizePercent}
            className='min-w-0'
          >
            <StudioSidebar
              update={update}
              project={project}
              screenplayNavigation={screenplayNavigation}
              selection={selection}
              onSelect={selectMovieStudioSurface}
              onHome={onHome}
              inspirationFoldersRevision={inspirationFoldersRevision}
              onInspirationFoldersChange={handleInspirationFoldersChange}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id='movie-studio-details'
            defaultSize={MOVIE_STUDIO_LAYOUT.detailsDefaultSizePercent}
            minSize={MOVIE_STUDIO_LAYOUT.detailsMinSizePercent}
            className='min-w-0 pl-3'
          >
            <PanelShell
              title={activeHeaderTitle}
              contentClassName={
                usesFlushPanelContent(selection.type) ? 'p-0' : undefined
              }
              action={
                selection.type === 'inspiration' ? (
                  <InspirationFolderCreateDialog
                    trigger='compact'
                    onCreate={handleCreateInspirationFolder}
                  />
                ) : selection.type === 'scene' ? (
                  activeSceneHeaderAction
                ) : null
              }
              saveNotification={activeSaveNotification}
            >
              {selection.type === 'projectInformation' ? (
                <ProjectDetailsPanel
                  project={project}
                  onProjectChange={onProjectChange}
                  onSaveStatusChange={handleProjectInformationSaveStatusChange}
                />
              ) : selection.type === 'inspiration' ||
                selection.type === 'lookbook' ? (
                <VisualLanguagePanel
                  project={project}
                  selection={selection}
                  onSelect={selectMovieStudioSurface}
                  onInspirationFoldersChange={handleInspirationFoldersChange}
                  inspirationFoldersRevision={inspirationFoldersRevision}
                />
              ) : selection.type === 'cast' ? (
                <CastOverviewPanel
                  projectName={project.project.projectName}
                  onSelect={selectMovieStudioSurface}
                />
              ) : selection.type === 'castMember' ? (
                <CastMemberPanel
                  key={selection.id}
                  projectName={project.project.projectName}
                  castMemberId={selection.id}
                />
              ) : selection.type === 'locations' ? (
                <LocationOverviewPanel
                  projectName={project.project.projectName}
                  onSelect={selectMovieStudioSurface}
                />
              ) : selection.type === 'location' ? (
                <LocationPanel
                  key={selection.id}
                  projectName={project.project.projectName}
                  locationId={selection.id}
                />
              ) : selection.type === 'props' ? (
                <PropOverviewPanel
                  projectName={project.project.projectName}
                  onSelect={selectMovieStudioSurface}
                />
              ) : selection.type === 'prop' ? (
                <PropPanel
                  key={selection.id}
                  projectName={project.project.projectName}
                  propId={selection.id}
                />
              ) : selection.type === 'storyArc' ? (
                <StoryArcPanel projectName={project.project.projectName} />
              ) : selection.type === 'trash' ? (
                <TrashPanel projectName={project.project.projectName} />
              ) : selection.type === 'screenplay' ? (
                <ScreenplayBeatGallery
                  externalScreenplayAction={fdxUpdate.status && fdxUpdate.status.state !== 'notApplicable' ? (
                    <Button variant='outline' onClick={fdxUpdate.show}>{fdxUpdate.status.state === 'pending' ? 'Screenplay update available' : 'External screenplay'}</Button>
                  ) : null}
                  projectName={project.project.projectName}
                  sceneCount={project.project.counts.scenes}
                  onSelect={selectMovieStudioSurface}
                />
              ) : (
                <ScenePanel
                  key={selection.id}
                  projectName={project.project.projectName}
                  sceneId={selection.id}
                  sceneTab={selection.sceneTab}
                  beatId={selection.beatId}
                  shotPlanId={selection.shotPlanId}
                  shotPlanTab={selection.shotPlanTab}
                  shotId={selection.shotId}
                  previsRevisionId={selection.previsRevisionId}
                  previsCoverageVideoId={selection.previsCoverageVideoId}
                  onSelect={selectMovieStudioSurface}
                  onHeaderActionChange={handleActiveSceneHeaderActionChange}
                  onHeaderTitleChange={handleActiveSceneHeaderTitleChange}
                  onSaveNotificationChange={handleActiveSceneSaveNotificationChange}
                  previousScene={sceneNeighbors.previousScene}
                  nextScene={sceneNeighbors.nextScene}
                  opening={
                    screenplayNavigation.orderedScenes[0]?.id === selection.id
                      ? screenplayNavigation.screenplay.screenplay.opening
                      : []
                  }
                  openingReferences={
                    screenplayNavigation.orderedScenes[0]?.id === selection.id
                      ? screenplayNavigation.screenplay.screenplay.references.filter(
                          (reference) =>
                            reference.target.type === 'openingElement'
                        )
                      : []
                  }
                />
              )}
            </PanelShell>
          </ResizablePanel>
        </ResizablePanelGroup>
      </main>
    </div>
  );
}

function usesFlushPanelContent(selectionType: StudioSelection['type']): boolean {
  return (
    selectionType === 'castMember' ||
    selectionType === 'projectInformation' ||
    selectionType === 'inspiration' ||
    selectionType === 'location' ||
    selectionType === 'prop' ||
    selectionType === 'lookbook' ||
    selectionType === 'trash' ||
    selectionType === 'screenplay' ||
    selectionType === 'scene'
  );
}
