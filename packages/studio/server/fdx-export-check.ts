import { promises as fs } from 'node:fs';
import {
  createStudioCoordinationService,
  studioScreenplayFdxExportResourceKey,
  type ProjectDataService,
  type RenkuConfigPathOptions,
  type StudioProjectRef,
} from '@gorenku/studio-core/server';
import type { LocalStudioBrowserSessionStore } from './local-browser-session-store.js';

/** How often the handoff files of shown Projects are checked. A check is a file stat on this computer, not a request. */
const CHECK_INTERVAL_MS = 1_000;

export interface FdxExportCheckOptions extends RenkuConfigPathOptions {
  store: LocalStudioBrowserSessionStore;
  projectData: Pick<ProjectDataService, 'readFdxExportLocation'>;
  log?: (message: string) => void;
}

export interface FdxExportCheck {
  /** Checks each shown Project's handoff file once. The server's timer calls it every second. */
  check(): Promise<void>;
  close(): void;
}

interface WatchedExport {
  exportPath: string;
  /** The file's size and modification time, or `absent`, when last checked. */
  mark: string;
  failed: boolean;
}

/**
 * The local server notices Final Draft or the agent saving the FDX handoff
 * file straight into a shown Project's folder, and announces
 * `screenplay:fdx-export` so the tabs check the update status. Every other
 * change to the file goes through Core, which announces it itself.
 */
export function attachFdxExportCheck(options: FdxExportCheckOptions): FdxExportCheck {
  const coordination = createStudioCoordinationService({ homeDir: options.homeDir });
  const log = options.log ?? (() => {});
  const watched = new Map<string, WatchedExport>();
  const unlocated = new Set<string>();
  let running: Promise<void> | null = null;

  const checkProject = async (project: StudioProjectRef) => {
    const key = `${project.id}:${project.name}`;
    const known = watched.get(key);
    if (!known) {
      const location = await options.projectData.readFdxExportLocation({ homeDir: options.homeDir, projectName: project.name })
        .catch((error: unknown) => {
          if (!unlocated.has(key)) log(`Cannot locate the FDX export of ${project.name}: ${errorMessage(error)}`);
          unlocated.add(key);
          return null;
        });
      if (location) {
        unlocated.delete(key);
        watched.set(key, { exportPath: location.exportPath, mark: await readMark(location.exportPath), failed: false });
      }
      return;
    }
    let mark: string;
    try {
      mark = await readMark(known.exportPath);
    } catch (error) {
      if (!known.failed) log(`Cannot check the FDX export of ${project.name}: ${errorMessage(error)}`);
      known.failed = true;
      return;
    }
    known.failed = false;
    if (mark === known.mark) return;
    known.mark = mark;
    await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      source: { kind: 'studio' },
      projectRef: project,
      resourceKeys: [studioScreenplayFdxExportResourceKey()],
    });
  };

  const check = async () => {
    const shown = options.store.shownProjects();
    const keys = new Set(shown.map((project) => `${project.id}:${project.name}`));
    for (const key of watched.keys()) if (!keys.has(key)) watched.delete(key);
    for (const key of unlocated) if (!keys.has(key)) unlocated.delete(key);
    for (const project of shown) await checkProject(project);
  };

  const timer = setInterval(() => {
    if (running) return;
    running = check()
      .catch((error: unknown) => log(`The FDX export check failed: ${errorMessage(error)}`))
      .finally(() => { running = null; });
  }, CHECK_INTERVAL_MS);
  timer.unref();

  return {
    check,
    close() {
      clearInterval(timer);
    },
  };
}

async function readMark(exportPath: string): Promise<string> {
  try {
    const stats = await fs.stat(exportPath);
    return `${stats.size}:${stats.mtimeMs}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'absent';
    throw error;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
