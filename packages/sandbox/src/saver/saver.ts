import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveCodexPanelStateFolder } from '@gorenku/studio-cli/runtime-composition';
import { compactStudioEventStore, createProjectDataService, initializeRenkuSetup, resolveProjectDatabasePath, resolveRenkuConfigDir, resolveRenkuStorageRoot, resolveStudioEventStorePath } from '@gorenku/studio-core/server';
import { resolveCurrentProjectPath } from '@gorenku/studio-core/server/project-selection';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { BusyState } from '../activity/busy-state.js';
import { resolveSavedMcpSessionsFolder } from '../processes/mcp-sessions.js';
import { FileHashCache } from './file-scan.js';
import { emptyProjectSaveState, type ProjectSaveState } from './project-save-state.js';
import { restoreAccountFolders, restoreProjects } from './restore.js';
import { mirrorTemporaryFiles, saveProject } from './save-cycle.js';
import { packAccountFolders, type AccountFolders } from './settings-archive.js';
import type { StorageClient } from './storage-client.js';

export const SAVE_INTERVAL_MS = 2 * 60_000;

export interface SaveFailure {
  code: string;
  message: string;
  suggestion?: string;
}

export interface SaverStatus {
  saving: boolean;
  lastSavedAt: string | null;
  failing: SaveFailure | null;
  /** Temporary files too large to mirror in one request. */
  skippedTemporaryFiles: string[];
}

/**
 * Restores the account at start, then saves every project while anything
 * changed: on a 2-minute schedule and on demand before the sandbox sleeps.
 */
export class Saver {
  private projects = new Map<string, ProjectSaveState>();
  private readonly hashCache = new FileHashCache();
  private settingsDigest: string | null = null;
  private cycle: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSavedAt: string | null = null;
  private failing: SaveFailure | null = null;
  private skippedTemporaryFiles: string[] = [];

  constructor(private readonly client: StorageClient, private readonly busy: BusyState) {}

  async restore(): Promise<void> {
    const folders = accountFolders();
    if (await restoreAccountFolders(this.client, folders)) {
      this.settingsDigest = (await packAccountFolders(folders)).digest;
    } else {
      await initializeRenkuSetup();
    }
    const storageRoot = await resolveRenkuStorageRoot();
    await fs.mkdir(storageRoot, { recursive: true });
    this.projects = await restoreProjects(this.client, storageRoot, this.hashCache);
  }

  start(intervalMs: number = SAVE_INTERVAL_MS): void {
    this.timer = setInterval(() => {
      if (!this.cycle) {
        void this.saveNow();
      }
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Saves now; if a cycle is already running, waits for it and then saves again so nothing is missed. */
  async saveNow(): Promise<SaverStatus> {
    while (this.cycle) {
      await this.cycle;
    }
    this.cycle = this.runCycle().finally(() => {
      this.cycle = null;
    });
    await this.cycle;
    return this.status();
  }

  status(): SaverStatus {
    return { saving: this.cycle !== null, lastSavedAt: this.lastSavedAt, failing: this.failing, skippedTemporaryFiles: this.skippedTemporaryFiles };
  }

  private async runCycle(): Promise<void> {
    const end = this.busy.begin('save');
    const failures: SaveFailure[] = [];
    const skipped: string[] = [];
    try {
      await this.saveSettings().catch((error: unknown) => failures.push(describeFailure(error)));
      const storageRoot = await resolveRenkuStorageRoot();
      for (const folderName of await listProjectFolders(storageRoot)) {
        try {
          const state = await this.stateFor(folderName);
          const projectFolder = path.join(storageRoot, folderName);
          await saveProject({ client: this.client, hashCache: this.hashCache, projectFolder, folderName, state });
          const mirror = await mirrorTemporaryFiles({ client: this.client, projectFolder, state });
          skipped.push(...mirror.skipped.map((relativePath) => `${folderName}/tmp/${relativePath}`));
        } catch (error) {
          failures.push(describeFailure(error));
        }
      }
    } catch (error) {
      failures.push(describeFailure(error));
    } finally {
      end();
    }
    this.failing = failures[0] ?? null;
    this.skippedTemporaryFiles = skipped;
    if (failures.length === 0) {
      this.lastSavedAt = new Date().toISOString();
    }
  }

  private async saveSettings(): Promise<void> {
    // Studio's event log travels with the account, so only its newest events are kept.
    await compactStudioEventStore();
    const { archive, digest } = await packAccountFolders(accountFolders());
    if (digest !== this.settingsDigest) {
      await this.client.putSettings(archive);
      this.settingsDigest = digest;
    }
  }

  /** Known projects keep their state; a renamed folder keeps its project's state; new projects start empty. */
  private async stateFor(folderName: string): Promise<ProjectSaveState> {
    const known = this.projects.get(folderName);
    if (known) {
      return known;
    }
    const { id } = await createProjectDataService().resolveStudioProjectRef({ projectName: folderName });
    const renamedFrom = [...this.projects.entries()].find(([, state]) => state.projectId === id)?.[0];
    const state = renamedFrom ? this.projects.get(renamedFrom)! : emptyProjectSaveState(id);
    if (renamedFrom) {
      this.projects.delete(renamedFrom);
    }
    this.projects.set(folderName, state);
    return state;
  }
}

function accountFolders(): AccountFolders {
  return {
    settings: resolveRenkuConfigDir(),
    panelState: resolveCodexPanelStateFolder(),
    mcpSessions: resolveSavedMcpSessionsFolder(),
    currentProject: resolveCurrentProjectPath(),
    studioEvents: resolveStudioEventStorePath(),
  };
}

async function listProjectFolders(storageRoot: string): Promise<string[]> {
  const entries = await fs.readdir(storageRoot, { withFileTypes: true });
  const folders: string[] = [];
  for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
    if (await fs.stat(resolveProjectDatabasePath(path.join(storageRoot, entry.name))).then(() => true, () => false)) {
      folders.push(entry.name);
    }
  }
  return folders;
}

function describeFailure(error: unknown): SaveFailure {
  if (isStructuredError(error)) {
    return { code: error.code, message: error.message, suggestion: error.suggestion };
  }
  return { code: 'SANDBOX_SAVE_FAILED', message: error instanceof Error ? error.message : String(error) };
}
