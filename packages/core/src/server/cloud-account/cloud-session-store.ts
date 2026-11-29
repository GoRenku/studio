import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRenkuConfigDir, type RenkuConfigPathOptions } from '../config/index.js';

/** A sign-in to Renku Cloud from this computer, kept readable only by its user. */
export interface CloudSession {
  /** The Renku Cloud address, such as https://app.gorenku.com. */
  origin: string;
  /** The protected resource the tokens are for: `<origin>/mcp`, as for AI apps. */
  resource: string;
  clientId: string;
  tokenEndpoint: string;
  accessToken: string;
  refreshToken: string | null;
  /** Milliseconds since the epoch. */
  expiresAt: number;
}

export const CLOUD_SESSION_FILE_NAME = 'cloud-session.json';

export function resolveCloudSessionPath(options: RenkuConfigPathOptions = {}): string {
  return path.join(resolveRenkuConfigDir(options), CLOUD_SESSION_FILE_NAME);
}

export async function readCloudSession(options: RenkuConfigPathOptions = {}): Promise<CloudSession | null> {
  try {
    return JSON.parse(await fs.readFile(resolveCloudSessionPath(options), 'utf8')) as CloudSession;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function writeCloudSession(session: CloudSession, options: RenkuConfigPathOptions = {}): Promise<void> {
  const target = resolveCloudSessionPath(options);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const staging = `${target}.${process.pid}.writing`;
  await fs.writeFile(staging, JSON.stringify(session, null, 2), { mode: 0o600 });
  await fs.rename(staging, target);
}

/** True when a session was there to forget. */
export async function deleteCloudSession(options: RenkuConfigPathOptions = {}): Promise<boolean> {
  try {
    await fs.rm(resolveCloudSessionPath(options));
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
