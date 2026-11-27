import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectAiAppsToRenkuCloud, disconnectAiAppsFromRenkuCloud } from '@gorenku/studio-core/server';
import { deleteCloudSession, downloadProjectFromRenkuCloud, signInToRenkuCloud, uploadProjectToRenkuCloud } from '@gorenku/studio-core/server/cloud-account';
import { runCloudCommand } from './cloud-command.js';

vi.mock('@gorenku/studio-core/server/cloud-account', () => ({
  DEFAULT_CLOUD_ORIGIN: 'https://app.gorenku.com',
  uploadProjectToRenkuCloud: vi.fn(),
  downloadProjectFromRenkuCloud: vi.fn(),
  signInToRenkuCloud: vi.fn(),
  deleteCloudSession: vi.fn(),
}));

vi.mock('@gorenku/studio-core/server', () => ({
  connectAiAppsToRenkuCloud: vi.fn(),
  disconnectAiAppsFromRenkuCloud: vi.fn(),
  createStudioCoordinationService: vi.fn(() => ({ appendStudioEvent: vi.fn(async () => undefined) })),
  createStudioOperationId: vi.fn(() => 'operation_test'),
  resolveRenkuStorageRoot: vi.fn(async () => '/library'),
}));

function createIo() {
  return { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } };
}

describe('renku cloud upload and download', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses either without --project, before reaching Renku Cloud', async () => {
    for (const subcommand of ['upload', 'download']) {
      await expect(runCloudCommand({ input: [subcommand], json: false, io: createIo() })).rejects.toMatchObject({
        code: 'CLI_CLOUD_PROJECT_REQUIRED',
        suggestion: `Use \`renku cloud ${subcommand} --project <name>\`.`,
      });
    }
    expect(uploadProjectToRenkuCloud).not.toHaveBeenCalled();
    expect(downloadProjectFromRenkuCloud).not.toHaveBeenCalled();
  });

  it('hands the Project, the library and the computer\'s home to Core, and prints the report', async () => {
    vi.mocked(uploadProjectToRenkuCloud).mockResolvedValue({
      projectName: 'the-harbor', origin: 'https://app.gorenku.com', resumed: true, filesSent: 2, filesSkipped: 5, bytesSent: 12, tables: 54, rows: 40, files: 7, preMigrationBackup: null,
    });
    const io = createIo();
    expect(await runCloudCommand({ input: ['upload'], project: 'the-harbor', storageRoot: '/films', json: false, io, homeDir: '/home/director' })).toBe(0);
    expect(uploadProjectToRenkuCloud).toHaveBeenCalledWith(expect.objectContaining({ projectName: 'the-harbor', storageRoot: '/films', homeDir: '/home/director' }));
    expect(io.stdout.log).toHaveBeenCalledWith('Uploaded the-harbor to Renku Cloud at https://app.gorenku.com, going on from the last upload.');
    expect(io.stdout.log).toHaveBeenCalledWith('Files: 7 (2 sent, 5 already there); rows: 40 in 54 tables.');

    vi.mocked(downloadProjectFromRenkuCloud).mockResolvedValue({
      projectName: 'the-harbor', origin: 'https://app.gorenku.com', projectPath: '/films/the-harbor', tables: 54, rows: 40, files: 7, bytesReceived: 12,
    });
    const json = createIo();
    expect(await runCloudCommand({ input: ['download'], project: 'the-harbor', json: true, io: json })).toBe(0);
    expect(JSON.parse(json.stdout.log.mock.calls[0]![0] as string)).toMatchObject({ projectName: 'the-harbor', projectPath: '/films/the-harbor' });
  });

  it('names every subcommand when it does not know one', async () => {
    await expect(runCloudCommand({ input: ['push'], json: false, io: createIo() })).rejects.toMatchObject({
      code: 'CLI_CLOUD_COMMAND_UNKNOWN',
      suggestion: expect.stringContaining('renku cloud download --project <name>'),
    });
  });
});

describe('renku cloud sign-in and sign-out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('signs Renku in, then connects Renku Cloud in the AI apps', async () => {
    vi.mocked(signInToRenkuCloud).mockResolvedValue({ origin: 'https://app.gorenku.com' } as Awaited<ReturnType<typeof signInToRenkuCloud>>);
    const io = createIo();
    await expect(runCloudCommand({ input: ['sign-in'], json: true, io })).resolves.toBe(0);
    expect(connectAiAppsToRenkuCloud).toHaveBeenCalledOnce();
    expect(JSON.parse(io.stdout.log.mock.calls.at(-1)?.[0])).toEqual({ signedIn: true, origin: 'https://app.gorenku.com', aiAppsConnected: true });
  });

  it('leaves the AI apps alone when signed in to another Renku Cloud address', async () => {
    vi.mocked(signInToRenkuCloud).mockResolvedValue({ origin: 'http://127.0.0.1:8787' } as Awaited<ReturnType<typeof signInToRenkuCloud>>);
    const io = createIo();
    await runCloudCommand({ input: ['sign-in'], cloudOrigin: 'http://127.0.0.1:8787', json: false, io });
    expect(connectAiAppsToRenkuCloud).not.toHaveBeenCalled();
    expect(io.stdout.log).toHaveBeenLastCalledWith('Codex and Claude Code connect only to https://app.gorenku.com; they were left as they are.');
  });

  it('does not connect the AI apps when the Renku sign-in fails', async () => {
    vi.mocked(signInToRenkuCloud).mockRejectedValue(new Error('sign-in refused'));
    await expect(runCloudCommand({ input: ['sign-in'], json: false, io: createIo() })).rejects.toThrow('sign-in refused');
    expect(connectAiAppsToRenkuCloud).not.toHaveBeenCalled();
  });

  it('signs Renku out, then disconnects the AI apps', async () => {
    vi.mocked(deleteCloudSession).mockResolvedValue(true);
    const io = createIo();
    await expect(runCloudCommand({ input: ['sign-out'], json: false, io })).resolves.toBe(0);
    expect(disconnectAiAppsFromRenkuCloud).toHaveBeenCalledOnce();
    expect(io.stdout.log).toHaveBeenCalledWith('Signed out of Renku Cloud on this computer.');
  });
});
