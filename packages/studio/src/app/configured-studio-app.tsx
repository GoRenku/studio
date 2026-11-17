import { Loader2 } from 'lucide-react';
import type { StudioSelection } from '@gorenku/studio-core/client';
import { ProjectLibraryScreen } from '@/features/project-library/project-library-screen';
import { MovieStudioScreen } from '@/features/movie-studio/movie-studio-screen';
import { useProjectSession, type ProjectSession } from '@/app/use-project-session';
import { StudioLiveUpdatesBanner } from '@/app/studio-live-updates-banner';
import { useStudioCoordination } from '@/app/use-studio-coordination';
import { useStarNote } from '@/app/use-star-note';
import type { StudioUpdateController } from './use-studio-update';

const defaultStudioSelection: StudioSelection = {
  type: 'projectInformation',
};

export function ConfiguredStudioApp({ update }: { update: StudioUpdateController }) {
  const projectSession = useProjectSession();
  const { liveUpdatesUnavailable } = useStudioCoordination({
    projectSession,
    studioSelection: {
      selection:
        projectSession.studioRouteSelection ?? defaultStudioSelection,
    },
  });
  useStarNote(projectSession.project?.project.projectName ?? null);

  return (
    <>
      {liveUpdatesUnavailable ? <StudioLiveUpdatesBanner /> : null}
      <ConfiguredStudioScreen projectSession={projectSession} update={update} />
    </>
  );
}

function ConfiguredStudioScreen({
  projectSession,
  update,
}: {
  projectSession: ProjectSession;
  update: StudioUpdateController;
}) {
  if (projectSession.isLoadingProjectRoute) {
    return (
      <div className='min-h-screen flex items-center justify-center bg-background text-foreground px-6'>
        <div className='max-w-xl w-full rounded-2xl border border-border/50 bg-card/60 p-8 shadow-lg flex flex-col gap-4 items-center'>
          <Loader2 className='w-5 h-5 animate-spin text-muted-foreground' />
          <p className='text-sm text-muted-foreground'>Loading Renku Studio...</p>
        </div>
      </div>
    );
  }

  if (projectSession.project) {
    return (
      <MovieStudioScreen
        key={projectSession.project.project.id}
        project={projectSession.project}
        onHome={projectSession.returnToProjectLibrary}
        onProjectChange={projectSession.updateCurrentProject}
        onNavigateSelection={projectSession.navigateToStudioSelectionRoute}
        selection={projectSession.studioRouteSelection}
        update={update}
      />
    );
  }

  return (
    <ProjectLibraryScreen
      update={update}
      error={projectSession.projectSessionError}
      library={projectSession.library}
      isLoadingLibrary={projectSession.isLoadingProjectLibrary}
      isSelectingProject={projectSession.isSelectingProject}
      onRefresh={projectSession.refreshProjectLibrary}
      onSelectProject={async (projectName) => {
        await projectSession.navigateToProject(projectName);
      }}
    />
  );
}
