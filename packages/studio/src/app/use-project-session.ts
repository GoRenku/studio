import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ScenePanelTab,
  StudioSelection,
} from '@gorenku/studio-core/client';
import {
  readStudioSelectionContext,
  readProject,
  readProjectLibrary,
} from '@/services/studio-projects-api';
import type {
  StudioSelectionContextResponse,
  ProjectLibraryWithHttp,
  ProjectShellWithHttp,
} from '@/services/studio-project-contracts';
import {
  SCENE_PANEL_TABS,
  type StudioSelectionHistory,
} from '@/features/movie-studio/movie-studio-selection';

type StudioRoute =
  | { screen: 'projectLibrary' }
  | {
      screen: 'movieStudio';
      projectName: string;
      selection: StudioSelection;
      routeError?: string;
    };

export interface ProjectSession {
  project: ProjectShellWithHttp | null;
  library: ProjectLibraryWithHttp | null;
  isLoadingProjectRoute: boolean;
  isLoadingProjectLibrary: boolean;
  isSelectingProject: boolean;
  projectSessionError: string | null;
  studioRouteSelection: StudioSelection | null;
  refreshProjectLibrary: () => Promise<void>;
  refreshProject: (projectName: string) => Promise<ProjectShellWithHttp>;
  navigateToProject: (projectName: string) => Promise<ProjectShellWithHttp | null>;
  navigateToStudioSelectionRoute: (
    selection: StudioSelection,
    navigation?: { projectName?: string; history?: StudioSelectionHistory }
  ) => Promise<{ routeChanged: boolean }>;
  updateCurrentProject: (project: ProjectShellWithHttp) => void;
  returnToProjectLibrary: () => void;
}

export function useProjectSession(): ProjectSession {
  const [project, setProject] = useState<ProjectShellWithHttp | null>(null);
  const [library, setLibrary] = useState<ProjectLibraryWithHttp | null>(null);
  const [isLoadingProjectRoute, setIsLoadingProjectRoute] = useState(true);
  const [isLoadingProjectLibrary, setIsLoadingProjectLibrary] = useState(false);
  const [isSelectingProject, setIsSelectingProject] = useState(false);
  const [projectSessionError, setProjectSessionError] = useState<string | null>(
    null
  );
  const [route, setRoute] = useState(readStudioRoute);
  const prefetchedProjectRef = useRef<ProjectShellWithHttp | null>(null);
  const currentProjectRef = useRef<ProjectShellWithHttp | null>(null);

  useEffect(() => {
    currentProjectRef.current = project;
  }, [project]);

  const refreshProjectLibrary = useCallback(async () => {
    setIsLoadingProjectLibrary(true);
    setProjectSessionError(null);
    try {
      setLibrary(await readProjectLibrary());
    } catch (libraryError) {
      setProjectSessionError(
        libraryError instanceof Error
          ? libraryError.message
          : 'Unable to load project library.'
      );
    } finally {
      setIsLoadingProjectLibrary(false);
    }
  }, []);

  const refreshProject = useCallback(async (projectName: string) => {
    const nextProject = await readProject(projectName);
    setProject(nextProject);
    return nextProject;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadRoute() {
      if (route.screen === 'movieStudio') {
        const currentProject = currentProjectRef.current;
        if (currentProject?.project.projectName === route.projectName) {
          try {
            const nextProject = await validateRouteSelection(
              currentProject,
              route
            );
            if (!cancelled && nextProject !== currentProject) {
              setProject(nextProject);
            }
            setProjectSessionError(null);
          } catch (routeError) {
            if (!cancelled) {
              setProject(null);
              await refreshProjectLibrary();
              setProjectSessionError(
                routeError instanceof Error
                  ? routeError.message
                  : 'Unable to load project.'
              );
            }
          } finally {
            if (!cancelled) {
              setIsLoadingProjectRoute(false);
              setIsSelectingProject(false);
            }
          }
          return;
        }
      }

      setIsLoadingProjectRoute(true);
      setProjectSessionError(null);
      try {
        if (route.screen === 'projectLibrary') {
          setProject(null);
          await refreshProjectLibrary();
          return;
        }

        const prefetchedProject = prefetchedProjectRef.current;
        prefetchedProjectRef.current = null;
        const nextProject =
          prefetchedProject?.project.projectName === route.projectName
            ? prefetchedProject
            : await readProject(route.projectName);
        const routeProject = await validateRouteSelection(nextProject, route);
        if (!cancelled) {
          setProject(routeProject);
          setIsSelectingProject(false);
        }
      } catch (routeError) {
        if (!cancelled) {
          setProject(null);
          if (route.screen === 'movieStudio') {
            await refreshProjectLibrary();
          }
          setProjectSessionError(
            routeError instanceof Error
              ? routeError.message
              : 'Unable to load project.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingProjectRoute(false);
          setIsSelectingProject(false);
        }
      }
    }

    void loadRoute();

    return () => {
      cancelled = true;
    };
  }, [refreshProjectLibrary, route]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(readStudioRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToProject = useCallback(async (projectName: string) => {
    setIsSelectingProject(true);
    setIsLoadingProjectRoute(true);
    setProjectSessionError(null);
    try {
      const nextProject = await readProject(projectName);
      prefetchedProjectRef.current = nextProject;
      setProject(nextProject);
      pushRoutePath(projectRoutePath(projectName));
      setRoute({
        screen: 'movieStudio',
        projectName,
        selection: { type: 'projectInformation' },
      });
      return nextProject;
    } catch (navigationError) {
      setProjectSessionError(
        navigationError instanceof Error
          ? navigationError.message
          : 'Unable to open project.'
      );
      setIsLoadingProjectRoute(false);
      setIsSelectingProject(false);
      return null;
    }
  }, []);

  const navigateToStudioSelectionRoute = useCallback(
    async (
      selection: StudioSelection,
      navigation: { projectName?: string; history?: StudioSelectionHistory } = {}
    ) => {
      const projectName =
        navigation.projectName ??
        project?.project.projectName ??
        (route.screen === 'movieStudio' ? route.projectName : null);
      if (!projectName) {
        return { routeChanged: false };
      }
      const path = studioSelectionRoutePath(projectName, selection);
      if (
        currentRoutePath() === path &&
        route.screen === 'movieStudio' &&
        route.projectName === projectName &&
        studioSelectionKey(route.selection) === studioSelectionKey(selection)
      ) {
        return { routeChanged: false };
      }
      if (navigation.history === 'replace') {
        replaceRoutePath(path);
      } else {
        pushRoutePath(path);
      }
      setRoute({
        screen: 'movieStudio',
        projectName,
        selection,
      });
      return { routeChanged: true };
    },
    [project, route]
  );

  const returnToProjectLibrary = useCallback(() => {
    setProject(null);
    setProjectSessionError(null);
    pushRoutePath('/');
    setRoute({ screen: 'projectLibrary' });
  }, []);

  const updateCurrentProject = useCallback((nextProject: ProjectShellWithHttp) => {
    setProject(nextProject);
  }, []);

  return {
    project,
    library,
    isLoadingProjectRoute,
    isLoadingProjectLibrary,
    isSelectingProject,
    projectSessionError,
    studioRouteSelection:
      route.screen === 'movieStudio' ? route.selection : null,
    refreshProjectLibrary,
    refreshProject,
    navigateToProject,
    navigateToStudioSelectionRoute,
    updateCurrentProject,
    returnToProjectLibrary,
  };
}

function readStudioRoute(): StudioRoute {
  const projectInformationRoute = /^\/projects\/([^/]+)\/?$/.exec(
    window.location.pathname
  );
  if (projectInformationRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(projectInformationRoute[1]),
      selection: { type: 'projectInformation' },
    };
  }

  const visualLanguageRoute = /^\/projects\/([^/]+)\/visual-language\/?$/.exec(
    window.location.pathname
  );
  if (visualLanguageRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(visualLanguageRoute[1]),
      selection: { type: 'inspiration' },
    };
  }

  const inspirationFolderRoute =
    /^\/projects\/([^/]+)\/visual-language\/inspiration\/([^/]+)\/?$/.exec(
      window.location.pathname
    );
  if (inspirationFolderRoute?.[1] && inspirationFolderRoute[2]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(inspirationFolderRoute[1]),
      selection: {
        type: 'inspiration',
        folderId: decodeURIComponent(inspirationFolderRoute[2]),
      },
    };
  }

  const inspirationRoute =
    /^\/projects\/([^/]+)\/visual-language\/inspiration\/?$/.exec(
      window.location.pathname
    );
  if (inspirationRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(inspirationRoute[1]),
      selection: { type: 'inspiration' },
    };
  }

  const lookbookRoute =
    /^\/projects\/([^/]+)\/visual-language\/lookbooks\/([^/]+)\/?$/.exec(
      window.location.pathname
    );
  if (lookbookRoute?.[1] && lookbookRoute[2]) {
    const kind = decodeURIComponent(lookbookRoute[2]);
    if (kind !== 'production' && kind !== 'storyboard') {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(lookbookRoute[1]),
        selection: { type: 'lookbook', kind: 'production' },
        routeError: `Unknown Lookbook kind: ${kind}`,
      };
    }
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(lookbookRoute[1]),
      selection: {
        type: 'lookbook',
        kind,
      },
    };
  }

  const lookbooksRoute =
    /^\/projects\/([^/]+)\/visual-language\/lookbooks\/?$/.exec(
      window.location.pathname
    );
  if (lookbooksRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(lookbooksRoute[1]),
      selection: { type: 'lookbook', kind: 'production' },
    };
  }

  const trashRoute = /^\/projects\/([^/]+)\/trash\/?$/.exec(
    window.location.pathname
  );
  if (trashRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(trashRoute[1]),
      selection: { type: 'trash' },
    };
  }

  const screenplayRoute = /^\/projects\/([^/]+)\/screenplay\/?$/.exec(
    window.location.pathname
  );
  if (screenplayRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(screenplayRoute[1]),
      selection: { type: 'screenplay' },
    };
  }

  const sceneRoute = /^\/projects\/([^/]+)\/scenes\/([^/]+)\/?$/.exec(
    window.location.pathname
  );
  if (sceneRoute?.[1] && sceneRoute[2]) {
    const search = new URLSearchParams(window.location.search);
    const sceneTabParam = search.get('sceneTab');
    const beatParam = search.get('beat');
    const shotPlanParam = search.get('shotPlan');
    const shotPlanTabParam = search.get('shotPlanTab');
    const shotParam = search.get('shot');
    const previsRevisionParam = search.get('previsRevision');
    const previsVideoParam = search.get('previsVideo');
    const sceneTab = sceneTabParam ? readScenePanelTab(sceneTabParam) : undefined;
    if (sceneTabParam && !sceneTab) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: `Unknown scene tab: ${sceneTabParam}`,
      };
    }
    if (beatParam && sceneTab !== 'beats') {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Beat route state requires sceneTab=beats.',
      };
    }
    if (shotPlanParam && sceneTab !== 'shotPlans') {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Shot Plan route state requires sceneTab=shotPlans.',
      };
    }
    if (shotParam && !shotPlanParam) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Shot route state requires a Shot Plan.',
      };
    }
    if (
      shotPlanTabParam
      && shotPlanTabParam !== 'shots'
      && shotPlanTabParam !== 'previs'
      && shotPlanTabParam !== 'staging'
      && shotPlanTabParam !== 'assetFiles'
      && shotPlanTabParam !== 'audio'
    ) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: `Unknown Shot Plan detail tab: ${shotPlanTabParam}`,
      };
    }
    if (shotPlanTabParam && !shotPlanParam) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Shot Plan detail tab requires a Shot Plan.',
      };
    }
    if ((shotPlanTabParam === 'assetFiles' || shotPlanTabParam === 'audio' || shotPlanTabParam === 'previs' || shotPlanTabParam === 'staging') && shotParam) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Shot focus is not valid on this Shot Plan detail tab.',
      };
    }
    if (previsRevisionParam && shotPlanTabParam !== 'previs') {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Previs revision route state requires shotPlanTab=previs.',
      };
    }
    if (previsVideoParam && !previsRevisionParam) {
      return {
        screen: 'movieStudio',
        projectName: decodeURIComponent(sceneRoute[1]),
        selection: { type: 'scene', id: decodeURIComponent(sceneRoute[2]) },
        routeError: 'Previs video route state requires a Previs revision.',
      };
    }
    const selection: StudioSelection = {
      type: 'scene',
      id: decodeURIComponent(sceneRoute[2]),
      ...(sceneTab ? { sceneTab } : {}),
      ...(beatParam ? { beatId: beatParam } : {}),
      ...(shotPlanParam ? { shotPlanId: shotPlanParam } : {}),
      ...(shotPlanTabParam === 'shots'
        || shotPlanTabParam === 'previs'
        || shotPlanTabParam === 'staging'
        || shotPlanTabParam === 'assetFiles'
        || shotPlanTabParam === 'audio'
        ? { shotPlanTab: shotPlanTabParam }
        : {}),
      ...(shotParam ? { shotId: shotParam } : {}),
      ...(previsRevisionParam ? { previsRevisionId: previsRevisionParam } : {}),
      ...(previsVideoParam ? { previsCoverageVideoId: previsVideoParam } : {}),
    };
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(sceneRoute[1]),
      selection,
    };
  }

  const castRoute = /^\/projects\/([^/]+)\/cast\/([^/]+)\/?$/.exec(
    window.location.pathname
  );
  if (castRoute?.[1] && castRoute[2]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(castRoute[1]),
      selection: { type: 'castMember', id: decodeURIComponent(castRoute[2]) },
    };
  }

  const castOverviewRoute = /^\/projects\/([^/]+)\/cast\/?$/.exec(
    window.location.pathname
  );
  if (castOverviewRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(castOverviewRoute[1]),
      selection: { type: 'cast' },
    };
  }

  const locationRoute = /^\/projects\/([^/]+)\/locations\/([^/]+)\/?$/.exec(
    window.location.pathname
  );
  if (locationRoute?.[1] && locationRoute[2]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(locationRoute[1]),
      selection: { type: 'location', id: decodeURIComponent(locationRoute[2]) },
    };
  }

  const locationOverviewRoute = /^\/projects\/([^/]+)\/locations\/?$/.exec(
    window.location.pathname
  );
  if (locationOverviewRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(locationOverviewRoute[1]),
      selection: { type: 'locations' },
    };
  }

  const propRoute = /^\/projects\/([^/]+)\/props\/([^/]+)\/?$/.exec(
    window.location.pathname
  );
  if (propRoute?.[1] && propRoute[2]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(propRoute[1]),
      selection: { type: 'prop', id: decodeURIComponent(propRoute[2]) },
    };
  }

  const propOverviewRoute = /^\/projects\/([^/]+)\/props\/?$/.exec(
    window.location.pathname
  );
  if (propOverviewRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(propOverviewRoute[1]),
      selection: { type: 'props' },
    };
  }

  const scenesRoute = /^\/projects\/([^/]+)\/scenes\/?$/.exec(
    window.location.pathname
  );
  if (scenesRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(scenesRoute[1]),
      selection: { type: 'storyArc' },
    };
  }

  const unknownProjectRoute = /^\/projects\/([^/]+)\/.+$/.exec(
    window.location.pathname
  );
  if (unknownProjectRoute?.[1]) {
    return {
      screen: 'movieStudio',
      projectName: decodeURIComponent(unknownProjectRoute[1]),
      selection: { type: 'projectInformation' },
      routeError: `Unknown project route: ${window.location.pathname}`,
    };
  }

  return { screen: 'projectLibrary' };
}

async function validateRouteSelection(
  project: ProjectShellWithHttp,
  route: Extract<StudioRoute, { screen: 'movieStudio' }>
): Promise<ProjectShellWithHttp> {
  if (route.routeError) {
    throw new Error(route.routeError);
  }

  const selection = route.selection;
  if (canResolveRouteSelection(project, selection)) {
    return project;
  }
  const context = await readStudioSelectionContext(project.project.projectName, {
    selection,
  });
  if (!context.valid) {
    throw new Error(selectionContextErrorMessage(selection, context));
  }
      return project;
}

function selectionContextErrorMessage(
  selection: StudioSelection,
  context: Extract<StudioSelectionContextResponse, { valid: false }>
): string {
  if (context.reason === 'unsupportedSelection') {
    return `Unsupported Movie Studio selection: ${selection.type}`;
  }
  if ('id' in selection) {
    return `${selectionTypeLabel(selection.type)} not found: ${selection.id}`;
  }
  if ('folderId' in selection && selection.folderId) {
    return `${selectionTypeLabel(selection.type)} not found: ${selection.folderId}`;
  }
  return `Movie Studio selection not found: ${selection.type}`;
}

function selectionTypeLabel(type: StudioSelection['type']): string {
  switch (type) {
    case 'castMember':
      return 'Cast member';
    case 'location':
      return 'Location';
    case 'prop':
      return 'Prop';
    case 'screenplay':
      return 'Screenplay';
    case 'scene':
      return 'Scene';
    case 'projectInformation':
      return 'Project information';
    case 'inspiration':
      return 'Inspiration';
    case 'lookbook':
      return 'Visual language';
    case 'trash':
      return 'Trash';
    case 'cast':
      return 'Cast';
    case 'locations':
      return 'Locations';
    case 'props':
      return 'Props';
    case 'storyArc':
      return 'Story Arc';
  }
}

function canResolveRouteSelection(
  project: ProjectShellWithHttp,
  selection: StudioSelection
): boolean {
  if (selection.type === 'castMember') {
    return project.navigation.cast.items.some((castEntry) => castEntry.id === selection.id);
  }
  if (selection.type === 'location') {
    return project.navigation.locations?.items.some((location) => location.id === selection.id) ?? false;
  }
  if (selection.type === 'prop') {
    return project.navigation.props.items.some((prop) => prop.id === selection.id);
  }
  if (selection.type === 'scene') {
    return project.navigation.screenplay.screenplay.scenes.some(
      (scene) => scene.id === selection.id
    );
  }
  if (selection.type === 'lookbook') {
    return true;
  }
  if (selection.type === 'inspiration' && selection.folderId) {
    return false;
  }
  return true;
}

function projectRoutePath(projectName: string): string {
  return `/projects/${encodeURIComponent(projectName)}`;
}

function studioSelectionRoutePath(
  projectName: string,
  selection: StudioSelection
): string {
  if (selection.type === 'cast') {
    return `${projectRoutePath(projectName)}/cast`;
  }
  if (selection.type === 'castMember') {
    return `${projectRoutePath(projectName)}/cast/${encodeURIComponent(selection.id)}`;
  }
  if (selection.type === 'locations') {
    return `${projectRoutePath(projectName)}/locations`;
  }
  if (selection.type === 'location') {
    return `${projectRoutePath(projectName)}/locations/${encodeURIComponent(selection.id)}`;
  }
  if (selection.type === 'props') {
    return `${projectRoutePath(projectName)}/props`;
  }
  if (selection.type === 'prop') {
    return `${projectRoutePath(projectName)}/props/${encodeURIComponent(selection.id)}`;
  }
  if (selection.type === 'inspiration') {
    const base = `${projectRoutePath(projectName)}/visual-language/inspiration`;
    return selection.folderId
      ? `${base}/${encodeURIComponent(selection.folderId)}`
      : base;
  }
  if (selection.type === 'lookbook') {
    return `${projectRoutePath(projectName)}/visual-language/lookbooks/${encodeURIComponent(selection.kind)}`;
  }
  if (selection.type === 'trash') {
    return `${projectRoutePath(projectName)}/trash`;
  }
  if (selection.type === 'storyArc') {
    return `${projectRoutePath(projectName)}/scenes`;
  }
  if (selection.type === 'screenplay') {
    return `${projectRoutePath(projectName)}/screenplay`;
  }
  if (selection.type === 'scene') {
    const base = `${projectRoutePath(projectName)}/scenes/${encodeURIComponent(selection.id)}`;
    const params = new URLSearchParams();
    const effectiveSceneTab = selection.sceneTab ?? 'narrative';
    if (effectiveSceneTab !== 'narrative') {
      params.set('sceneTab', effectiveSceneTab);
    }
    if (selection.beatId) {
      params.set('beat', selection.beatId);
    }
    if (selection.shotPlanId) {
      params.set('shotPlan', selection.shotPlanId);
    }
    if (selection.shotPlanTab) {
      params.set('shotPlanTab', selection.shotPlanTab);
    }
    if (selection.shotId) {
      params.set('shot', selection.shotId);
    }
    if (selection.previsRevisionId) {
      params.set('previsRevision', selection.previsRevisionId);
    }
    if (selection.previsCoverageVideoId) {
      params.set('previsVideo', selection.previsCoverageVideoId);
    }
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  }
  return projectRoutePath(projectName);
}

function studioSelectionKey(selection: StudioSelection): string {
  return JSON.stringify(selection);
}

function pushRoutePath(path: string): void {
  if (currentRoutePath() === path) {
    return;
  }
  window.history.pushState({}, '', path);
}

function replaceRoutePath(path: string): void {
  if (currentRoutePath() === path) {
    return;
  }
  window.history.replaceState({}, '', path);
}

function currentRoutePath(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function readScenePanelTab(value: string): ScenePanelTab | null {
  return SCENE_PANEL_TABS.includes(value as ScenePanelTab)
    ? (value as ScenePanelTab)
    : null;
}
