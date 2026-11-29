import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRenkuStateDir, type RenkuConfigPathOptions } from '../config/index.js';
import type { StudioBrowserSession } from '../studio-coordination/browser-sessions.js';
import { StudioCoordinationError } from '../studio-coordination/errors.js';
import {
  isStudioRuntimeDescriptorUsable,
  readStudioRuntimeDescriptor,
} from '../studio-coordination/runtime-descriptor.js';
import type { StudioBrowserSessions } from './account-state-store.js';

export const STUDIO_BROWSER_SESSIONS_FILE_NAME = 'studio-browser-sessions.json' as const;

/** The tabs the local Studio server holds, written by that server on every change. */
export interface LocalStudioBrowserSessionsFile {
  version: '0.1.0';
  serverInstanceId: string;
  updatedAt: string;
  sessions: StudioBrowserSession[];
}

export function resolveStudioBrowserSessionsPath(options: RenkuConfigPathOptions = {}): string {
  return path.join(resolveRenkuStateDir(options), STUDIO_BROWSER_SESSIONS_FILE_NAME);
}

/** Replaces the presence file whole; readers in other processes never see a partial file. */
export async function writeLocalStudioBrowserSessions(
  file: Omit<LocalStudioBrowserSessionsFile, 'version'>,
  options: RenkuConfigPathOptions = {}
): Promise<void> {
  const target = resolveStudioBrowserSessionsPath(options);
  const staging = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.writeFile(staging, JSON.stringify({ version: '0.1.0', ...file } satisfies LocalStudioBrowserSessionsFile, null, 2), 'utf8');
    await fs.rename(staging, target);
  } finally {
    await fs.rm(staging, { force: true });
  }
}

/**
 * The local edition's presence: the sessions the running Studio server wrote.
 * When that server is no longer running, or another server took its place,
 * its open connections are gone too, so they count as lost from the server's
 * last heartbeat.
 */
export class LocalStudioBrowserSessions implements StudioBrowserSessions {
  constructor(private readonly options: RenkuConfigPathOptions) {}

  async list(): Promise<StudioBrowserSession[]> {
    const file = await readPresenceFile(this.options);
    if (!file) {
      return [];
    }
    const runtime = await readStudioRuntimeDescriptor(this.options);
    const serverRunning = runtime?.serverInstanceId === file.serverInstanceId && isStudioRuntimeDescriptorUsable(runtime);
    if (serverRunning) {
      return file.sessions;
    }
    const lostAt = runtime?.serverInstanceId === file.serverInstanceId ? runtime.heartbeatAt : file.updatedAt;
    return file.sessions.map((session) => session.connection === 'open' ? { ...session, connection: 'lost', closedAt: lostAt } : session);
  }
}

async function readPresenceFile(options: RenkuConfigPathOptions): Promise<LocalStudioBrowserSessionsFile | null> {
  const filePath = resolveStudioBrowserSessionsPath(options);
  let contents: string;
  try {
    contents = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw presenceFileUnreadable(filePath);
  }
  try {
    const parsed = JSON.parse(contents) as LocalStudioBrowserSessionsFile;
    if (parsed.version === '0.1.0' && typeof parsed.serverInstanceId === 'string' && Array.isArray(parsed.sessions)) {
      return parsed;
    }
  } catch {
    // Reported below with the file's path.
  }
  throw presenceFileUnreadable(filePath);
}

function presenceFileUnreadable(filePath: string): StudioCoordinationError {
  return new StudioCoordinationError(
    'STUDIO_COORDINATION046',
    `Studio's tab presence file at ${filePath} could not be read.`,
    { suggestion: 'Restart Studio; it writes the file again when a tab connects.' }
  );
}
