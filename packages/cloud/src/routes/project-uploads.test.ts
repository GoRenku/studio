import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { memoryEnv } from '../testing/memory-bucket.js';
import { routeProjectUpload } from './project-uploads.js';

vi.mock('../accounts/agent-tokens.js', () => ({ verifyAgentToken: vi.fn(async () => ({ workosUserId: 'user-a' })) }));
vi.mock('../accounts/accounts.js', () => ({ resolveAccount: vi.fn(async () => ({ accountId: 'acct-upload' })) }));

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

function upload(env: Env, method: string, path: string, body?: string, headers: Record<string, string> = {}) {
  const bytes = body === undefined ? undefined : new TextEncoder().encode(body);
  return routeProjectUpload(new Request(`https://app.gorenku.com/cloud/project-uploads${path}`, {
    method,
    body,
    headers: { Authorization: 'Bearer token', ...(bytes === undefined ? {} : { 'Content-Length': String(bytes.length) }), ...headers },
  }), env);
}

const json = { 'Content-Type': 'application/json' };
const recordBody = (projectFolder: string) => JSON.stringify({ expectedLatest: null, projectFolder, fileCount: 1, totalBytes: 20 });

async function sendProject(env: Env, projectId: string, projectFolder: string, saveId: string) {
  await upload(env, 'PUT', `/projects/${projectId}/stored-files/${hashOf('Ada, a cartographer')}`, 'Ada, a cartographer');
  await upload(env, 'PUT', `/projects/${projectId}/saves/${saveId}/database`, 'database');
  await upload(env, 'PUT', `/projects/${projectId}/saves/${saveId}/file-list`, 'file-list');
  return await upload(env, 'POST', `/projects/${projectId}/saves/${saveId}/record`, recordBody(projectFolder), json);
}

const errorCode = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

describe('project uploads from a person\'s computer', () => {
  it('records a new project straight into the account and asks the sandbox to show it', async () => {
    const { env, newSavesShown } = memoryEnv();
    expect((await upload(env, 'POST', '/projects/project_basilica/upload-check', JSON.stringify({ projectFolder: 'urban-basilica' }), json)).status).toBe(200);
    const recorded = await sendProject(env, 'project_basilica', 'urban-basilica', '20261113T200000000Z');
    expect(recorded.status).toBe(201);
    expect(await recorded.json()).toMatchObject({ recorded: { projectFolder: 'urban-basilica' }, sandbox: 'next-wake' });
    expect(newSavesShown).toEqual(['acct-upload']);
    const projects = (await (await upload(env, 'GET', '/projects')).json()) as { projects: unknown[] };
    expect(projects.projects).toHaveLength(1);
  });

  it('never replaces a project the account has, and refuses a folder another project uses', async () => {
    const { env } = memoryEnv();
    await sendProject(env, 'project_basilica', 'urban-basilica', '20261113T200000000Z');
    const again = await upload(env, 'POST', '/projects/project_basilica/upload-check', JSON.stringify({ projectFolder: 'urban-basilica' }), json);
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe('FRONT_DOOR_PROJECT_UPLOAD_EXISTS');
    expect(await errorCode(await sendProject(env, 'project_basilica', 'urban-basilica', '20261113T210000000Z'))).toBe('FRONT_DOOR_PROJECT_UPLOAD_EXISTS');
    expect(await errorCode(await sendProject(env, 'project_other', 'urban-basilica', '20261113T220000000Z'))).toBe('FRONT_DOOR_PROJECT_FOLDER_TAKEN');
  });

  it('offers only what an upload needs', async () => {
    const { env } = memoryEnv();
    await sendProject(env, 'project_basilica', 'urban-basilica', '20261113T200000000Z');
    for (const [method, path] of [['GET', `/projects/project_basilica/stored-files/${hashOf('Ada, a cartographer')}`], ['GET', '/settings'], ['GET', '/projects/project_basilica/saves/20261113T200000000Z/database'], ['PUT', '/projects/project_basilica/temporary-files/a.md']]) {
      const response = await upload(env, method!, path!);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(await errorCode(response)).toBe('FRONT_DOOR_PROJECT_UPLOAD_ENDPOINT_UNKNOWN');
    }
  });
});
